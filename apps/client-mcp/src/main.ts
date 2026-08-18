#!/usr/bin/env node
import { KeyhortClient, validateEnvironmentName } from "@keyhort/client";
import { MCPServer } from "./server.js";

const USAGE =
  "usage: keyhort-client-mcp list [--json] | keyhort-client-mcp mcp | " +
  "keyhort-client-mcp save ID --description TEXT (--env NAME | --stdin)";

interface SaveInput {
  id: string;
  description: string;
  environmentName?: string;
}

export async function run(args: string[]): Promise<void> {
  if (args.length === 0) throw new Error(USAGE);
  const client = KeyhortClient.fromEnvironment();
  switch (args[0]) {
    case "list": {
      if (args.length !== 1 && !(args.length === 2 && args[1] === "--json"))
        throw new Error(USAGE);
      console.log(JSON.stringify(await client.list(), null, 2));
      return;
    }
    case "mcp":
      if (args.length !== 1) throw new Error(USAGE);
      await new MCPServer(client, client).serve();
      return;
    case "save": {
      const input = parseSave(args.slice(1));
      const value = await readSaveValue(input);
      console.log(
        JSON.stringify(await client.save(input.id, input.description, value)),
      );
      return;
    }
    default:
      throw new Error(USAGE);
  }
}

export function parseSave(args: string[]): SaveInput {
  if (args.length < 4 || args[1] !== "--description" || args[2].trim() === "")
    throw new Error(USAGE);
  const input: SaveInput = { id: args[0], description: args[2].trim() };
  if (args.length === 5 && args[3] === "--env") {
    validateEnvironmentName(args[4]);
    input.environmentName = args[4];
  } else if (!(args.length === 4 && args[3] === "--stdin")) {
    throw new Error(USAGE);
  }
  return input;
}

async function readSaveValue(input: SaveInput): Promise<string> {
  if (input.environmentName) {
    const value = process.env[input.environmentName];
    if (value === undefined)
      throw new Error(
        `environment variable ${input.environmentName} is not set`,
      );
    return value;
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += bytes.length;
    if (size > 1 << 20) throw new Error("secret from stdin exceeds 1 MiB");
    chunks.push(bytes);
  }
  let value = Buffer.concat(chunks);
  if (value.at(-1) === 0x0a) {
    value = value.subarray(0, -1);
    if (value.at(-1) === 0x0d) value = value.subarray(0, -1);
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(value);
  } catch {
    throw new Error("secret must be valid UTF-8");
  }
}

run(process.argv.slice(2)).catch((cause: unknown) => {
  console.error(cause instanceof Error ? cause.message : String(cause));
  process.exitCode = 1;
});
