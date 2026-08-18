#!/usr/bin/env node
import { KeyhortClient } from "@keyhort/client";
import { execute, loadConfig } from "./core.js";

const USAGE =
  "usage: keyhort-client-inject-env exec --reason TEXT [--secret ID] -- COMMAND [ARG...]";

export function parseExec(args: string[]): {
  reason: string;
  secretIDs: string[];
  command: string[];
} {
  if (args.length < 2 || args[0] !== "--reason" || args[1] === "")
    throw new Error(USAGE);
  const reason = args[1];
  let index = 2;
  let secretIDs: string[] = [];
  if (args.length >= index + 2 && args[index] === "--secret") {
    secretIDs = [args[index + 1]];
    index += 2;
  }
  if (index >= args.length || args[index] !== "--" || index + 1 >= args.length)
    throw new Error(USAGE);
  return { reason, secretIDs, command: args.slice(index + 1) };
}

export async function run(args: string[]): Promise<void> {
  if (args.length === 0 || args[0] !== "exec") throw new Error(USAGE);
  const input = parseExec(args.slice(1));
  await execute(
    KeyhortClient.fromEnvironment(),
    loadConfig("agent.toml"),
    input.reason,
    input.secretIDs,
    input.command,
  );
}

run(process.argv.slice(2)).catch((cause: unknown) => {
  console.error(cause instanceof Error ? cause.message : String(cause));
  process.exitCode = 1;
});
