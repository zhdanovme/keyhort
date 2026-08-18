import { afterEach, describe, expect, it } from "vitest";
import {
  AdminSession,
  masterSigningSeed,
  parseAPICredential,
  parseMaster,
} from "@keyhort/admin-core";
import { KeyhortClient } from "@keyhort/client";
import type { State } from "@keyhort/vault-api";
import {
  VaultSystemFixture,
  deletePending,
  expectError,
  requireCapturedRequest,
  signedRequest,
} from "./vault-system-fixture.js";

const fixture = new VaultSystemFixture();

afterEach(() => fixture.cleanup());

describe("production Vault agent mutation API", () => {
  it("[API-01] lets only the owner delete its current pending revision", async () => {
    const directory = fixture.temporaryDirectory();
    const vault = await fixture.startVault(directory);
    const initialized = await fixture.initialized(vault.url);
    const owner = new KeyhortClient(vault.url, initialized.credential);
    const foreignCredential =
      await initialized.admin.createAPIKey("foreign-agent");
    const foreign = new KeyhortClient(vault.url, foreignCredential);
    const ownerAPI = parseAPICredential(initialized.credential);
    await owner.save("owner-pending", "owner pending", "owner-value-canary");
    await foreign.save(
      "foreign-pending",
      "foreign pending",
      "foreign-value-canary",
    );
    await initialized.admin.view();
    await initialized.admin.upsertSecret("managed", {
      description: "managed",
      value: "managed-value-canary",
      recipients: [ownerAPI.id],
    });

    await expectError(
      await deletePending(vault.url, ownerAPI, "owner-pending", 2),
      409,
    );
    await expectError(
      await deletePending(vault.url, ownerAPI, "foreign-pending", 1),
      404,
    );
    await expectError(
      await deletePending(vault.url, ownerAPI, "managed", 1),
      404,
    );

    const beforeDelete = await initialized.admin.view();
    const deleted = await deletePending(
      vault.url,
      ownerAPI,
      "owner-pending",
      1,
    );
    expect(deleted.status).toBe(200);
    await expect(deleted.json()).resolves.toMatchObject({
      secret_id: "owner-pending",
      secret_revision: 1,
      state_revision: beforeDelete.revision + 1,
    });
    await expect(owner.list()).resolves.not.toContainEqual({
      id: "owner-pending",
      description: "owner pending",
    });
    await expect(foreign.list()).resolves.toContainEqual({
      id: "foreign-pending",
      description: "foreign pending",
    });
  });

  it("[API-02] accepts an exact state retry but rejects changed bytes at the same revision", async () => {
    const directory = fixture.temporaryDirectory();
    const vault = await fixture.startVault(directory);
    let captured: Request | undefined;
    const recordingFetch: typeof fetch = async (input, init) => {
      const request = new Request(input, init);
      if (
        request.method === "PUT" &&
        new URL(request.url).pathname === "/v1/state"
      ) {
        captured = request.clone();
      }
      return fetch(request);
    };
    const admin = new AdminSession(recordingFetch);
    await admin.connect(vault.url);
    const bootstrap = await admin.bootstrap();
    captured = undefined;
    await admin.createAPIKey("retry-agent");
    const committed = requireCapturedRequest(captured);
    const committedBody = await committed.clone().text();

    const retry = await fetch(committed.clone());
    expect(retry.status).toBe(200);
    await expect(retry.json()).resolves.toEqual({ revision: 1 });

    const changed = JSON.parse(committedBody) as State;
    changed.api_keys[0].name = "changed-name";
    const changedBody = JSON.stringify(changed);
    const master = parseMaster(bootstrap.master_key);
    const changedResponse = await signedRequest(vault.url, {
      actor: "master",
      seed: masterSigningSeed(master),
      method: "PUT",
      path: "/v1/state",
      body: changedBody,
    });
    await expectError(changedResponse, 409);

    const current = await signedRequest(vault.url, {
      actor: "master",
      seed: masterSigningSeed(master),
      method: "GET",
      path: "/v1/state",
    });
    expect(current.status).toBe(200);
    expect(await current.text()).toBe(committedBody);
  });
});
