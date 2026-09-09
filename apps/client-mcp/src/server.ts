import { createInterface } from "node:readline";
import type { Catalog, Saver } from "@keyhort/client";

const MCP_INSTRUCTIONS =
  "Use list_keys to discover available IDs. " +
  "Use save_key to create or update a pending secret. Its value argument is sensitive " +
  "and may be retained by the MCP client or transcript; save_key never returns the value. " +
  "For transcript-free input, use `keyhort-client-mcp save` with --env or --stdin. " +
  "To use an existing key, run `getkey ID --reason PURPOSE -- COMMAND`; reason must " +
  "explain exactly which operation needs the key (maximum 140 characters), and is " +
  "authenticated and written to retrieval audit.";

interface RPCResponse {
  jsonrpc: "2.0";
  id?: unknown;
  result?: unknown;
  error?: { code: number; message: string };
}

export class MCPServer {
  constructor(
    private readonly catalog: Catalog,
    private readonly saver: Saver,
  ) {}

  async serve(
    input: NodeJS.ReadableStream = process.stdin,
    output: NodeJS.WritableStream = process.stdout,
  ): Promise<void> {
    const lines = createInterface({ input, crlfDelay: Infinity });
    for await (const line of lines) {
      if (Buffer.byteLength(line) > 8 << 20)
        throw new Error("MCP request exceeds 8 MiB");
      let request: unknown;
      try {
        request = JSON.parse(line);
      } catch {
        output.write(
          `${JSON.stringify(rpcError(undefined, -32700, "parse error"))}\n`,
        );
        continue;
      }
      if (!isRecord(request) || !("id" in request)) continue;
      const response = await this.handle(request);
      output.write(`${JSON.stringify(response)}\n`);
    }
  }

  private async handle(request: Record<string, unknown>): Promise<RPCResponse> {
    const id = request.id;
    switch (request.method) {
      case "initialize":
        return {
          jsonrpc: "2.0",
          id,
          result: {
            protocolVersion: "2025-06-18",
            capabilities: { tools: {} },
            serverInfo: { name: "keyhort-client-mcp", version: "0.1.0" },
            instructions: MCP_INSTRUCTIONS,
          },
        };
      case "tools/list":
        return {
          jsonrpc: "2.0",
          id,
          result: { tools: [listTool, saveTool] },
        };
      case "tools/call":
        return this.callTool(id, request.params);
      default:
        return rpcError(id, -32601, "method not found");
    }
  }

  private async callTool(id: unknown, raw: unknown): Promise<RPCResponse> {
    if (
      !isRecord(raw) ||
      typeof raw.name !== "string" ||
      !isRecord(raw.arguments)
    )
      return rpcError(id, -32602, "invalid tool call");
    if (raw.name === "list_keys") return this.listKeys(id, raw.arguments);
    if (raw.name === "save_key") return this.saveKey(id, raw.arguments);
    return rpcError(id, -32602, "invalid tool call");
  }

  private async listKeys(
    id: unknown,
    argumentsValue: Record<string, unknown>,
  ): Promise<RPCResponse> {
    if (Object.keys(argumentsValue).length !== 0)
      return rpcError(id, -32602, "invalid list_keys call");
    try {
      const keys = await this.catalog.list();
      return toolResult(id, { keys });
    } catch {
      return toolFailure(id, "catalog request failed");
    }
  }

  private async saveKey(
    id: unknown,
    argumentsValue: Record<string, unknown>,
  ): Promise<RPCResponse> {
    const description =
      typeof argumentsValue.description === "string"
        ? argumentsValue.description.trim()
        : "";
    if (
      Object.keys(argumentsValue).length !== 3 ||
      typeof argumentsValue.id !== "string" ||
      description === "" ||
      typeof argumentsValue.value !== "string" ||
      Buffer.byteLength(argumentsValue.value) > 1 << 20
    )
      return rpcError(id, -32602, "invalid save_key call");
    try {
      return toolResult(
        id,
        await this.saver.save(
          argumentsValue.id,
          description,
          argumentsValue.value,
        ),
      );
    } catch {
      return toolFailure(id, "save request failed");
    }
  }
}

const listTool = {
  name: "list_keys",
  description:
    "List available key IDs and descriptions. Values and environment mappings are never returned.",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: true,
  },
};

const saveTool = {
  name: "save_key",
  description:
    "Create or update a pending secret encrypted for this API identity. " +
    "The value is sensitive MCP input and may be retained in the client or transcript. " +
    "The result never returns the value.",
  inputSchema: {
    type: "object",
    properties: {
      id: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" },
      description: { type: "string", minLength: 1 },
      value: {
        type: "string",
        description: "Sensitive plaintext value.",
        maxLength: 1 << 20,
      },
    },
    required: ["id", "description", "value"],
    additionalProperties: false,
  },
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: true,
  },
};

function toolResult(id: unknown, structuredContent: unknown): RPCResponse {
  return {
    jsonrpc: "2.0",
    id,
    result: {
      content: [{ type: "text", text: JSON.stringify(structuredContent) }],
      structuredContent,
    },
  };
}

function toolFailure(id: unknown, text: string): RPCResponse {
  return {
    jsonrpc: "2.0",
    id,
    result: { isError: true, content: [{ type: "text", text }] },
  };
}

function rpcError(id: unknown, code: number, message: string): RPCResponse {
  return {
    jsonrpc: "2.0",
    ...(id === undefined ? {} : { id }),
    error: { code, message },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
