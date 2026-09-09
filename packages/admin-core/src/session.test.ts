import { describe, expect, it } from "vitest";
import type { State } from "@keyhort/vault-api";
import { AdminSession } from "./session.js";

describe("AdminSession", () => {
  it("calls a browser-style fetch with the global receiver", async () => {
    const browserFetch = async function (
      this: unknown,
      _input: string | URL | Request,
      _init?: RequestInit,
    ): Promise<Response> {
      expect(this).toBe(globalThis);
      return json(emptyState(), 200, {
        "Keyhort-Vault-Initialized": "false",
      });
    } as typeof fetch;

    const admin = new AdminSession(browserFetch);
    await expect(admin.connect("http://vault.test")).resolves.toMatchObject({
      connected: true,
      vault_initialized: false,
    });
  });

  it("bootstraps and performs the complete encrypted admin lifecycle", async () => {
    const vault = new MemoryVault();
    const admin = new AdminSession(vault.fetch);

    expect(await admin.connect("http://vault.test")).toMatchObject({
      connected: true,
      vault_initialized: false,
      unlocked: false,
    });
    const bootstrap = await admin.bootstrap();
    expect(bootstrap.master_key).toMatch(/^keyhort-master1\./);

    const credential = await admin.createAPIKey("ci-agent");
    const apiKeyID = credential.split(".")[1];
    expect(credential).toMatch(/^keyhort1\.api_/);
    await admin.renameAPIKey(apiKeyID, "ci-production");

    await admin.upsertSecret("github", {
      description: "repository token",
      value: "secret-value",
      recipients: [apiKeyID],
    });
    expect(await admin.view()).toEqual({
      revision: 3,
      api_keys: [{ id: apiKeyID, name: "ci-production", disabled: false }],
      secrets: [
        {
          id: "github",
          description: "repository token",
          recipients: [apiKeyID],
          pending: false,
        },
      ],
    });
    expect(vault.serializedState()).not.toContain("secret-value");
    expect(vault.serializedState()).not.toContain("repository token");
    expect(await admin.audit()).toEqual({
      events: [vault.auditEvent],
    });

    const second = new AdminSession(vault.fetch);
    await second.connect("http://vault.test");
    await second.unlock(bootstrap.master_key);
    expect((await second.view()).revision).toBe(3);

    await admin.revokeAPIKey(apiKeyID);
    expect(await admin.view()).toMatchObject({
      revision: 4,
      api_keys: [],
      secrets: [{ recipients: [] }],
    });
    await admin.deleteSecret("github");
    expect(await admin.view()).toMatchObject({ revision: 5, secrets: [] });
  });

  it("disables and re-enables an API identity without removing its grants", async () => {
    const vault = new MemoryVault();
    const admin = new AdminSession(vault.fetch);
    await admin.connect("http://vault.test");
    await admin.bootstrap();
    const credential = await admin.createAPIKey("toggle-agent");
    const apiKeyID = credential.split(".")[1];
    await admin.upsertSecret("github", {
      description: "repository token",
      value: "secret-value",
      recipients: [apiKeyID],
    });

    await admin.setAPIKeyDisabled(apiKeyID, true);
    expect(await admin.view()).toMatchObject({
      revision: 3,
      api_keys: [{ id: apiKeyID, name: "toggle-agent", disabled: true }],
      secrets: [{ recipients: [apiKeyID] }],
    });
    expect(vault.serializedState()).toContain('"disabled":true');

    await admin.setAPIKeyDisabled(apiKeyID, true);
    expect((await admin.view()).revision).toBe(3);

    await admin.setAPIKeyDisabled(apiKeyID, false);
    expect(await admin.view()).toMatchObject({
      revision: 4,
      api_keys: [{ id: apiKeyID, disabled: false }],
      secrets: [{ recipients: [apiKeyID] }],
    });

    const beforeFailure = await admin.view();
    await expect(admin.setAPIKeyDisabled("api_unknown", true)).rejects.toThrow(
      "not found",
    );
    await expect(admin.view()).resolves.toEqual(beforeFailure);
  });

  it("requires a value for a new secret and rejects unknown recipients", async () => {
    const vault = new MemoryVault();
    const admin = new AdminSession(vault.fetch);
    await admin.connect("http://vault.test");
    await admin.bootstrap();

    await expect(
      admin.upsertSecret("github", { description: "d", recipients: [] }),
    ).rejects.toThrow("value is required");
    await expect(
      admin.upsertSecret("github", {
        description: "d",
        value: "v",
        recipients: ["api_unknown"],
      }),
    ).rejects.toThrow("unknown recipient");
  });

  it("rejects a stale admin mutation until explicit refresh", async () => {
    const vault = new MemoryVault();
    const first = new AdminSession(vault.fetch);
    await first.connect("http://vault.test");
    const bootstrap = await first.bootstrap();

    const second = new AdminSession(vault.fetch);
    await second.connect("http://vault.test");
    await second.unlock(bootstrap.master_key);
    await first.view();
    await second.view();

    await first.createAPIKey("first-agent");
    await expect(second.createAPIKey("stale-agent")).rejects.toThrow(
      "Vault state changed from revision 0 to 1",
    );
    expect((await second.view()).revision).toBe(1);
    await second.createAPIKey("second-agent");
    expect((await first.view()).revision).toBe(2);
  });
});

class MemoryVault {
  private initialized = false;
  private state: State = emptyState();
  readonly auditEvent = {
    timestamp: "2026-08-15T12:00:00Z",
    request_id: "req_test",
    actor_id: "api_test",
    actor_name: "ci-agent",
    actor_trusted: true,
    secret_id: "github",
    reason: "run tests",
    state_revision: 3,
    secret_revision: 1,
    result: "allowed" as const,
  };

  readonly fetch = async (
    input: string | URL | Request,
    init?: RequestInit,
  ): Promise<Response> => {
    const request = new Request(input, init);
    const path = new URL(request.url).pathname;
    if (path === "/v1/audit") {
      if (
        request.method !== "GET" ||
        !request.headers.get("Keyhort-Signature")
      ) {
        return json({ error: "invalid identity or signature" }, 401);
      }
      return json({ events: [this.auditEvent] });
    }
    if (path !== "/v1/state") return json({ error: "not found" }, 404);
    if (request.method === "GET") {
      if (!this.initialized) {
        return json(this.state, 200, { "Keyhort-Vault-Initialized": "false" });
      }
      if (!request.headers.get("Keyhort-Signature")) {
        return json({ error: "invalid identity or signature" }, 401);
      }
      return json(this.state, 200, { "Keyhort-Vault-Initialized": "true" });
    }
    if (request.method !== "PUT") return json({ error: "not found" }, 404);
    const next = (await request.json()) as State;
    if (!this.initialized) {
      if (
        !request.headers.get("Keyhort-Master-Public-Key") ||
        next.revision !== 0
      ) {
        return json({ error: "invalid bootstrap" }, 400);
      }
      this.initialized = true;
      this.state = structuredClone(next);
      return json({ revision: 0 });
    }
    if (next.revision !== this.state.revision + 1) {
      return json({ error: "revision conflict" }, 409);
    }
    this.state = structuredClone(next);
    return json({ revision: next.revision });
  };

  serializedState(): string {
    return JSON.stringify(this.state);
  }
}

function emptyState(): State {
  return { format: "keyhort-state-v1", revision: 0, api_keys: [], secrets: [] };
}

function json(
  body: unknown,
  status = 200,
  headers: HeadersInit = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}
