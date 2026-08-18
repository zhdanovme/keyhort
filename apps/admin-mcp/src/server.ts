import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";
import { AdminSession } from "@keyhort/admin-core";
import { callTool } from "./call-tool.js";
import type { AdminOperations } from "./operations.js";
import { adminMCPInstructions, adminTools } from "./tools.js";

interface RPCRequest {
  jsonrpc: string;
  id?: unknown;
  method: string;
  params?: unknown;
}

interface RPCResponse {
  jsonrpc: "2.0";
  id?: unknown;
  result?: unknown;
  error?: { code: number; message: string };
}

export { adminTools } from "./tools.js";

export async function serveAdminMCP(
  input: Readable,
  output: Writable,
  admin: AdminOperations = new AdminSession(),
): Promise<void> {
  const lines = createInterface({ input, crlfDelay: Infinity });
  for await (const line of lines) {
    let request: RPCRequest;
    try {
      request = JSON.parse(line) as RPCRequest;
    } catch {
      write(output, {
        jsonrpc: "2.0",
        error: { code: -32700, message: "parse error" },
      });
      continue;
    }
    if (request.id === undefined) continue;
    const response: RPCResponse = { jsonrpc: "2.0", id: request.id };
    try {
      switch (request.method) {
        case "initialize":
          response.result = {
            protocolVersion: "2025-06-18",
            capabilities: { tools: {} },
            serverInfo: { name: "keyhort-admin", version: "0.1.0" },
            instructions: adminMCPInstructions,
          };
          break;
        case "ping":
          response.result = {};
          break;
        case "tools/list":
          response.result = { tools: adminTools };
          break;
        case "tools/call":
          response.result = await callTool(admin, request.params);
          break;
        default:
          response.error = { code: -32601, message: "method not found" };
      }
    } catch (cause) {
      response.error = { code: -32602, message: message(cause) };
    }
    write(output, response);
  }
}

function write(output: Writable, value: RPCResponse): void {
  output.write(`${JSON.stringify(value)}\n`);
}

function message(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}
