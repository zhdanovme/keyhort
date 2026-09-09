import { createServer, type Server } from "node:http";
import { once } from "node:events";
import { afterEach, describe, expect, it } from "vitest";
import {
  AdminSession,
  apiSigningSeed,
  encryptPendingSecret,
  parseAPICredential,
  signRequest,
  utf8,
} from "@keyhort/admin-core";
import { KeyhortClient } from "@keyhort/client";
import { VaultHandler } from "./handler.js";
import { MemoryAudit, MemoryMasterKeyStore, MemoryStore } from "./storage.js";

const servers: Server[] = [];

afterEach(async () => {
  await Promise.all(
    servers
      .splice(0)
      .map(
        (server) =>
          new Promise<void>((resolve) => server.close(() => resolve())),
      ),
  );
});

describe("TypeScript Vault vertical slice", () => {
  it("bootstraps, serves admin state, decrypts for an agent, and audits", async () => {
    const fixture = await startFixture();
    const admin = new AdminSession();
    expect(await admin.connect(fixture.url)).toMatchObject({
      vault_initialized: false,
    });
    await admin.bootstrap();
    const credential = await admin.createAPIKey("codex-ci");
    await admin.upsertSecret("github", {
      description: "GitHub token",
      value: "github-secret",
      recipients: [(await admin.view()).api_keys[0].id],
    });

    const client = new KeyhortClient(fixture.url, credential);
    await expect(client.list()).resolves.toEqual([
      { id: "github", description: "GitHub token" },
    ]);
    await expect(
      client.retrieve("github", "run integration tests"),
    ).resolves.toBe("github-secret");
    expect((await admin.audit()).events[0]).toMatchObject({
      actor_name: "codex-ci",
      secret_id: "github",
      reason: "run integration tests",
      result: "allowed",
    });
  });

  it("creates and updates an identity-owned pending secret", async () => {
    const fixture = await initializedFixture();
    const client = new KeyhortClient(fixture.url, fixture.credential);

    await expect(
      client.save("stripe", "Stripe token", "first"),
    ).resolves.toEqual({
      id: "stripe",
      revision: 1,
      saved: true,
    });
    await expect(
      client.retrieve("stripe", "test pending secret"),
    ).resolves.toBe("first");
    await expect(
      client.save("stripe", "Stripe token", "second"),
    ).resolves.toMatchObject({
      revision: 2,
    });
    await expect(
      client.retrieve("stripe", "test pending update"),
    ).resolves.toBe("second");
  });

  it("rejects a disabled identity and restores its original credential after enable", async () => {
    const fixture = await initializedFixture(true);
    const client = new KeyhortClient(fixture.url, fixture.credential);
    const identity = (await fixture.admin.view()).api_keys[0];

    await expect(client.list()).resolves.toHaveLength(1);
    await expect(
      client.retrieve("github", "before identity disable"),
    ).resolves.toBe("must-not-leak");

    await fixture.admin.setAPIKeyDisabled(identity.id, true);
    expect(await fixture.admin.view()).toMatchObject({
      api_keys: [{ id: identity.id, disabled: true }],
      secrets: [{ recipients: [identity.id] }],
    });
    await expect(client.list()).rejects.toThrow("401");
    await expect(
      client.retrieve("github", "while identity disabled"),
    ).rejects.toThrow("401");
    await expect(
      client.save("pending", "disabled identity write", "value"),
    ).rejects.toThrow("401");

    await fixture.admin.setAPIKeyDisabled(identity.id, false);
    await expect(client.list()).resolves.toEqual([
      { id: "github", description: "GitHub token" },
    ]);
    await expect(
      client.retrieve("github", "after identity enable"),
    ).resolves.toBe("must-not-leak");
    await expect(
      client.save("pending", "enabled identity write", "value"),
    ).resolves.toMatchObject({ saved: true });
  });

  it("fails closed without returning ciphertext when durable audit fails", async () => {
    const fixture = await initializedFixture(true);
    const client = new KeyhortClient(fixture.url, fixture.credential);
    fixture.audit.error = new Error("disk unavailable");

    await expect(
      client.retrieve("github", "production deploy"),
    ).rejects.toThrow("retrieval audit unavailable");
  });

  it("enforces configured browser origins", async () => {
    const fixture = await startFixture();
    const denied = await fetch(`${fixture.url}/v1/state`, {
      headers: { Origin: "https://attacker.example" },
    });
    expect(denied.status).toBe(403);

    const allowed = await fetch(`${fixture.url}/v1/state`, {
      method: "OPTIONS",
      headers: { Origin: "http://localhost:5173" },
    });
    expect(allowed.status).toBe(204);
    expect(allowed.headers.get("Access-Control-Allow-Origin")).toBe(
      "http://localhost:5173",
    );
  });

  it("binds the authenticated retrieval reason into the signature", async () => {
    const fixture = await initializedFixture(true);
    const tamperingFetch: typeof fetch = async (input, init = {}) => {
      const headers = new Headers(init.headers);
      headers.set("Keyhort-Retrieve-Reason", "different reason");
      return fetch(input, { ...init, headers });
    };
    const client = new KeyhortClient(
      fixture.url,
      fixture.credential,
      tamperingFetch,
    );
    await expect(
      client.retrieve("github", "production deploy"),
    ).rejects.toThrow("invalid identity or signature");
    expect(fixture.audit.events.at(-1)).toMatchObject({
      actor_trusted: false,
      reason: "different reason",
      result: "invalid_signature",
    });
  });

  it("hides missing grants and prevents agents from replacing managed secrets", async () => {
    const fixture = await initializedFixture(true);
    const ungrantedCredential = await fixture.admin.createAPIKey("ungranted");
    const ungranted = new KeyhortClient(fixture.url, ungrantedCredential);
    await expect(
      ungranted.retrieve("github", "try missing grant"),
    ).rejects.toThrow("vault returned 404: not found");
    expect(fixture.audit.events.at(-1)).toMatchObject({
      actor_name: "ungranted",
      actor_trusted: true,
      result: "denied",
    });
    const granted = new KeyhortClient(fixture.url, fixture.credential);
    await expect(
      granted.save("github", "replacement", "malicious replacement"),
    ).rejects.toThrow("secret is not an agent-owned pending secret");
  });

  it("treats an exact pending write retry as idempotent", async () => {
    const fixture = await initializedFixture();
    const credential = parseAPICredential(fixture.credential);
    const record = encryptPendingSecret(
      credential,
      "stripe",
      1,
      "Stripe token",
      "secret",
    );
    const body = JSON.stringify({
      revision: 1,
      catalog: record.recipients[0].catalog,
      value: record.recipients[0].value,
    });
    const path = "/v1/secrets/stripe";
    const headers = {
      "Content-Type": "application/json",
      "Keyhort-Actor": credential.id,
      "Keyhort-Signature": signRequest(
        credential.id,
        "PUT",
        path,
        utf8(body),
        apiSigningSeed(credential.key),
      ),
    };
    const first = await fetch(`${fixture.url}${path}`, {
      method: "PUT",
      headers,
      body,
    });
    const second = await fetch(`${fixture.url}${path}`, {
      method: "PUT",
      headers,
      body,
    });
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(await second.json()).toMatchObject({ state_revision: 2 });
  });
});

async function initializedFixture(withSecret = false) {
  const fixture = await startFixture();
  const admin = new AdminSession();
  await admin.connect(fixture.url);
  await admin.bootstrap();
  const credential = await admin.createAPIKey("agent-test");
  if (withSecret) {
    const identity = (await admin.view()).api_keys[0].id;
    await admin.upsertSecret("github", {
      description: "GitHub token",
      value: "must-not-leak",
      recipients: [identity],
    });
  }
  return { ...fixture, admin, credential };
}

async function startFixture() {
  const audit = new MemoryAudit();
  const handler = new VaultHandler({
    masterKeys: new MemoryMasterKeyStore(),
    store: new MemoryStore(),
    audit,
    allowedOrigins: ["http://localhost:5173"],
  });
  const server = createServer((request, response) => {
    handler.serve(request, response).catch((cause) => {
      response.destroy(cause as Error);
    });
  });
  servers.push(server);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("missing address");
  return { url: `http://127.0.0.1:${address.port}`, audit };
}
