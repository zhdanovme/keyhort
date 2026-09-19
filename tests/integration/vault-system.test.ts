import { existsSync, readFileSync, statSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import {
  AdminSession,
  apiSigningSeed,
  masterSigningSeed,
  parseAPICredential,
  parseMaster,
} from "@keyhort/admin-core";
import { KeyhortClient } from "@keyhort/client";
import {
  assertNoSensitivePattern,
  assertNoSensitiveText,
} from "../helpers/sensitive.js";
import { VaultProcess } from "../helpers/vault-process.js";
import {
  VaultSystemFixture,
  expectError,
  signedRequest,
} from "./vault-system-fixture.js";

const fixture = new VaultSystemFixture();

afterEach(() => fixture.cleanup());

describe("production Vault system", () => {
  it("[STORAGE-OWNERSHIP] does not lock shared paths: a second Vault on the same directory starts independently", async () => {
    const directory = fixture.temporaryDirectory();
    const first = await fixture.startVault(directory);

    const second = await VaultProcess.start(directory);
    try {
      await expect(fetch(`${first.url}/v1/state`)).resolves.toMatchObject({
        status: 200,
      });
      await expect(fetch(`${second.url}/v1/state`)).resolves.toMatchObject({
        status: 200,
      });
      for (const path of Object.values(first.paths))
        expect(existsSync(`${path}.keyhort-lock`)).toBe(false);
    } finally {
      await second.stop();
    }

    await first.stop();
    const replacement = await fixture.startVault(directory);
    await expect(fetch(`${replacement.url}/v1/state`)).resolves.toMatchObject({
      status: 200,
    });
  });

  it("[RUN-02][RES-01] preserves state, grants, master identity, and audit across restart", async () => {
    const directory = fixture.temporaryDirectory();
    let vault = await fixture.startVault(directory);
    const admin = new AdminSession();
    await expect(admin.connect(vault.url)).resolves.toMatchObject({
      vault_initialized: false,
      unlocked: false,
    });
    const { master_key: masterKey } = await admin.bootstrap();
    const credential = await admin.createAPIKey("restart-agent");
    const apiKeyID = parseAPICredential(credential).id;
    const managedValue = "managed-canary-Ax7vPNf0q52Db8mQ";
    const pendingValue = "pending-canary-kL9wT4yRc31Zs6uE";
    await admin.upsertSecret("managed", {
      description: "managed-description-canary",
      value: managedValue,
      recipients: [apiKeyID],
    });
    const client = new KeyhortClient(vault.url, credential);
    await client.save("pending", "pending-description-canary", pendingValue);
    await expect(client.retrieve("managed", "before restart")).resolves.toBe(
      managedValue,
    );

    const expectedView = await admin.view();
    const expectedState = readFileSync(vault.paths.state, "utf8");
    const expectedAudit = readFileSync(vault.paths.audit, "utf8");
    const expectedPublicKey = readFileSync(vault.paths.masterPublicKey, "utf8");
    assertNoSensitiveText(
      expectedState,
      [masterKey, credential, managedValue, pendingValue],
      "persisted state exposed sensitive material",
    );
    expect(statSync(vault.paths.state).mode & 0o777).toBe(0o600);

    await vault.stop();
    vault = await fixture.startVault(directory);
    expect(readFileSync(vault.paths.state, "utf8")).toBe(expectedState);
    expect(readFileSync(vault.paths.audit, "utf8")).toBe(expectedAudit);
    expect(readFileSync(vault.paths.masterPublicKey, "utf8")).toBe(
      expectedPublicKey,
    );

    const restartedAdmin = new AdminSession();
    await expect(restartedAdmin.connect(vault.url)).resolves.toMatchObject({
      vault_initialized: true,
      unlocked: false,
    });
    await restartedAdmin.unlock(masterKey);
    await expect(restartedAdmin.view()).resolves.toEqual(expectedView);

    const restartedClient = new KeyhortClient(vault.url, credential);
    await expect(restartedClient.list()).resolves.toEqual([
      { id: "managed", description: "managed-description-canary" },
      { id: "pending", description: "pending-description-canary" },
    ]);
    await expect(
      restartedClient.retrieve("pending", "after restart"),
    ).resolves.toBe(pendingValue);
    const events = (await restartedAdmin.audit()).events;
    expect(events.map((event) => event.reason)).toEqual([
      "after restart",
      "before restart",
    ]);
    assertNoSensitiveText(
      readFileSync(vault.paths.audit, "utf8"),
      [masterKey, credential, managedValue, pendingValue],
      "retrieval audit exposed sensitive material",
    );
    assertNoSensitiveText(
      vault.stdout + vault.stderr,
      [masterKey, credential, managedValue, pendingValue],
      "Vault diagnostics exposed sensitive material",
    );
  });

  it("[OBS-03] separates authenticated actor types from invalid authentication", async () => {
    const directory = fixture.temporaryDirectory();
    const vault = await fixture.startVault(directory);
    const initialized = await fixture.initialized(vault.url);
    const master = parseMaster(initialized.masterKey);
    const api = parseAPICredential(initialized.credential);
    const revision = (await initialized.admin.view()).revision;

    const masterList = await signedRequest(vault.url, {
      actor: "master",
      seed: masterSigningSeed(master),
      method: "GET",
      path: "/v1/secrets",
    });
    await expectError(masterList, 404);

    const masterRetrieve = await signedRequest(vault.url, {
      actor: "master",
      seed: masterSigningSeed(master),
      method: "GET",
      path: "/v1/secrets/missing",
      reason: "actor route separation",
    });
    await expectError(masterRetrieve, 404);

    for (const path of ["/v1/state", "/v1/audit"]) {
      const apiManagement = await signedRequest(vault.url, {
        actor: api.id,
        seed: apiSigningSeed(api.key),
        method: "GET",
        path,
      });
      await expectError(apiManagement, 404);
    }

    const invalidSignature = await fetch(`${vault.url}/v1/secrets`, {
      headers: {
        "Keyhort-Actor": api.id,
        "Keyhort-Signature": "invalid-signature-canary",
      },
    });
    await expectError(invalidSignature, 401);

    const queryVariant = await signedRequest(vault.url, {
      actor: api.id,
      seed: apiSigningSeed(api.key),
      method: "GET",
      path: "/v1/secrets",
      requestPath: "/v1/secrets?unexpected=true",
    });
    await expectError(queryVariant, 404);

    const malformedBody = "{} trailing-data-canary";
    const malformed = await signedRequest(vault.url, {
      actor: api.id,
      seed: apiSigningSeed(api.key),
      method: "PUT",
      path: "/v1/secrets/malformed",
      body: malformedBody,
    });
    await expectError(malformed, 400);

    const encodedPath = await fetch(`${vault.url}/v1/secrets/%6dissing`);
    await expectError(encodedPath, 404);

    const unknownRoute = await fetch(`${vault.url}/v1/private-admin`);
    await expectError(unknownRoute, 404);

    const oversized = await fetch(`${vault.url}/v1/secrets/oversized`, {
      method: "PUT",
      body: "x".repeat((16 << 20) + 1),
    });
    await expectError(oversized, 413);
    expect((await initialized.admin.view()).revision).toBe(revision);
  });

  it("[OBS-02] records allowed and denied retrieval outcomes without sensitive fields", async () => {
    const directory = fixture.temporaryDirectory();
    const vault = await fixture.startVault(directory);
    const initialized = await fixture.initialized(vault.url);
    const granted = new KeyhortClient(vault.url, initialized.credential);
    const deniedCredential =
      await initialized.admin.createAPIKey("denied-agent");
    const denied = new KeyhortClient(vault.url, deniedCredential);
    const grantedID = parseAPICredential(initialized.credential).id;
    const deniedID = parseAPICredential(deniedCredential).id;
    const secretValue = "audit-value-canary-Q5eN8tY2";
    await initialized.admin.upsertSecret("audit-secret", {
      description: "audit-description-canary",
      value: secretValue,
      recipients: [grantedID],
    });

    await granted.list();
    expect((await initialized.admin.audit()).events).toEqual([]);
    await expect(
      granted.retrieve("audit-secret", "allowed reason"),
    ).resolves.toBe(secretValue);
    await expect(
      denied.retrieve("audit-secret", "denied reason"),
    ).rejects.toThrow("404");
    await expect(
      denied.retrieve("unknown-secret", "unknown reason"),
    ).rejects.toThrow("404");

    const deniedAPI = parseAPICredential(deniedCredential);
    const missingReason = await signedRequest(vault.url, {
      actor: deniedID,
      seed: apiSigningSeed(deniedAPI.key),
      method: "GET",
      path: "/v1/secrets/audit-secret",
      signatureReason: "reason absent on wire",
    });
    await expectError(missingReason, 400);

    const changedReason = await signedRequest(vault.url, {
      actor: deniedID,
      seed: apiSigningSeed(deniedAPI.key),
      method: "GET",
      path: "/v1/secrets/audit-secret",
      reason: "changed reason",
      signatureReason: "signed reason",
    });
    await expectError(changedReason, 401);

    const events = (await initialized.admin.audit()).events;
    expect(events.map((event) => event.result)).toEqual([
      "invalid_signature",
      "invalid_reason",
      "not_found",
      "denied",
      "allowed",
    ]);
    expect(events[0]).toMatchObject({
      actor_id: deniedID,
      actor_name: "denied-agent",
      actor_trusted: false,
      reason: "changed reason",
    });
    expect(events.at(-1)).toMatchObject({
      actor_id: grantedID,
      actor_name: "system-agent",
      actor_trusted: true,
      secret_id: "audit-secret",
      reason: "allowed reason",
    });
    const serializedEvents = JSON.stringify(events);
    assertNoSensitiveText(
      serializedEvents,
      [
        initialized.masterKey,
        secretValue,
        initialized.credential,
        deniedCredential,
      ],
      "audit response exposed sensitive material",
    );
    assertNoSensitivePattern(
      serializedEvents,
      /ciphertext/i,
      "audit response exposed ciphertext",
    );
    expect(
      events.every(
        (event) =>
          !("signature" in event) &&
          !("credential" in event) &&
          !("value" in event) &&
          !("ciphertext" in event),
      ),
    ).toBe(true);
  });
});
