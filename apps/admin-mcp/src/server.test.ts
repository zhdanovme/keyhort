import { PassThrough, Readable } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import type { SessionStatus } from "@keyhort/admin-core";
import { adminTools, serveAdminMCP } from "./server.js";

describe("admin MCP", () => {
  it("exposes the complete admin surface with sensitive warnings", () => {
    expect(adminTools.map((tool) => tool.name)).toEqual([
      "admin_status",
      "admin_connect",
      "admin_disconnect",
      "admin_bootstrap",
      "admin_unlock",
      "admin_get_state",
      "admin_create_api_key",
      "admin_rename_api_key",
      "admin_set_api_key_disabled",
      "admin_revoke_api_key",
      "admin_upsert_secret",
      "admin_delete_secret",
    ]);
    expect(
      adminTools.every((tool) =>
        tool.description.includes("full Keyhort administrator"),
      ),
    ).toBe(true);
  });

  it("dispatches API identity disable state", async () => {
    const admin = fakeAdmin();
    const input = Readable.from([
      `${JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "admin_set_api_key_disabled",
          arguments: { api_key_id: "api_one", disabled: true },
        },
      })}\n`,
    ]);
    const output = new PassThrough();
    let body = "";
    output.on("data", (chunk) => (body += chunk.toString()));

    await serveAdminMCP(input, output, admin);

    expect(admin.setAPIKeyDisabled).toHaveBeenCalledWith("api_one", true);
    expect(JSON.parse(body).result.structuredContent).toEqual({ ok: true });
  });

  it("dispatches full secret input without altering it", async () => {
    const admin = fakeAdmin();
    const requests = [
      { jsonrpc: "2.0", id: 1, method: "tools/list" },
      {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "admin_upsert_secret",
          _meta: { progressToken: "codex-call" },
          arguments: {
            secret_id: "github",
            description: "repository token",
            value: "secret-value",
            recipients: ["api_one"],
          },
        },
      },
    ];
    const input = Readable.from(
      requests.map((request) => `${JSON.stringify(request)}\n`),
    );
    const output = new PassThrough();
    let body = "";
    output.on("data", (chunk) => (body += chunk.toString()));

    await serveAdminMCP(input, output, admin);

    expect(admin.upsertSecret).toHaveBeenCalledWith("github", {
      description: "repository token",
      value: "secret-value",
      recipients: ["api_one"],
    });
    const responses = body
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(responses[0].result.tools).toHaveLength(12);
    expect(responses[1].result.structuredContent).toEqual({ ok: true });
  });
});

function fakeAdmin() {
  const status: SessionStatus = {
    connected: false,
    vault_initialized: false,
    unlocked: false,
  };
  return {
    status: vi.fn(() => status),
    disconnect: vi.fn(() => status),
    connect: vi.fn(async () => status),
    bootstrap: vi.fn(async () => ({ ...status, master_key: "master" })),
    unlock: vi.fn(async () => status),
    view: vi.fn(async () => ({ revision: 0, api_keys: [], secrets: [] })),
    createAPIKey: vi.fn(async (_name: string) => "credential"),
    renameAPIKey: vi.fn(async () => undefined),
    setAPIKeyDisabled: vi.fn(async () => undefined),
    revokeAPIKey: vi.fn(async () => undefined),
    upsertSecret: vi.fn(async () => undefined),
    deleteSecret: vi.fn(async () => undefined),
  };
}
