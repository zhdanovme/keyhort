import { PassThrough, Readable } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import { MCPServer } from "./server.js";

describe("agent MCP server", () => {
  it("lists keys and saves without returning plaintext", async () => {
    const client = {
      list: vi.fn(async () => [{ id: "github", description: "GitHub token" }]),
      save: vi.fn(async () => ({
        id: "stripe",
        revision: 1,
        saved: true as const,
      })),
    };
    const requests = [
      { jsonrpc: "2.0", id: 1, method: "tools/list" },
      {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "list_keys", arguments: {} },
      },
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "save_key",
          arguments: {
            id: "stripe",
            description: " Stripe token ",
            value: "plaintext-secret",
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

    await new MCPServer(client, client).serve(input, output);

    const responses = body
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(
      responses[0].result.tools.map((tool: { name: string }) => tool.name),
    ).toEqual(["list_keys", "save_key"]);
    expect(responses[1].result.structuredContent.keys[0].id).toBe("github");
    expect(client.save).toHaveBeenCalledWith(
      "stripe",
      "Stripe token",
      "plaintext-secret",
    );
    expect(JSON.stringify(responses[2])).not.toContain("plaintext-secret");
  });

  it("keeps TOML injection outside MCP and points agents to getkey", async () => {
    const client = { list: vi.fn(), save: vi.fn() };
    const requests = [
      { jsonrpc: "2.0", id: 1, method: "initialize" },
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
    ];
    const output = new PassThrough();
    let body = "";
    output.on("data", (chunk) => (body += chunk.toString()));

    await new MCPServer(client, client).serve(
      Readable.from(requests.map((request) => `${JSON.stringify(request)}\n`)),
      output,
    );

    const responses = body
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(responses[0].result.instructions).toContain(
      "getkey ID --reason PURPOSE -- COMMAND",
    );
    expect(responses[0].result.instructions).toMatch(
      /reason[\s\S]*operation[\s\S]*140 characters/i,
    );
    expect(responses[0].result.instructions).not.toContain("agent.toml");
    expect(
      responses[1].result.tools.map((tool: { name: string }) => tool.name),
    ).toEqual(["list_keys", "save_key"]);
  });

  it("rejects unexpected tool arguments", async () => {
    const client = { list: vi.fn(), save: vi.fn() };
    const request = {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "list_keys", arguments: { unexpected: true } },
    };
    const output = new PassThrough();
    let body = "";
    output.on("data", (chunk) => (body += chunk.toString()));
    await new MCPServer(client, client).serve(
      Readable.from([`${JSON.stringify(request)}\n`]),
      output,
    );
    expect(JSON.parse(body).error).toMatchObject({ code: -32602 });
  });
});
