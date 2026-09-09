import { readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { parse } from "smol-toml";
import {
  CREDENTIAL_VARIABLE,
  URL_VARIABLE,
  validateEnvironmentName,
  type Retriever,
} from "@keyhort/client";
import { normalizeRetrieveReason, validateSecretID } from "@keyhort/admin-core";

export interface Config {
  env: Record<string, string>;
}

export interface ExecuteOptions {
  environment?: NodeJS.ProcessEnv;
  signal?: AbortSignal;
  onWarning?: (warning: string) => void;
}

export function loadConfig(path: string): Config {
  let source: string;
  try {
    source = readFileSync(path, "utf8");
  } catch (cause) {
    throw new Error(`read agent config: ${message(cause)}`);
  }
  let decoded: unknown;
  try {
    decoded = parse(source);
  } catch (cause) {
    throw new Error(`decode agent config: ${message(cause)}`);
  }
  if (!isRecord(decoded) || Object.keys(decoded).some((key) => key !== "env")) {
    throw new Error("decode agent config: unknown field");
  }
  const config = { env: decoded.env } as Config;
  validateConfig(config);
  return config;
}

export function validateConfig(config: Config): void {
  if (!isRecord(config.env) || Object.keys(config.env).length === 0)
    throw new Error("agent config [env] map is empty");
  const names = new Map<string, string>();
  for (const [secretID, environmentName] of Object.entries(config.env)) {
    validateSecretID(secretID);
    if (typeof environmentName !== "string")
      throw new Error(`invalid env name ${JSON.stringify(environmentName)}`);
    validateEnvironmentName(environmentName);
    const previous = names.get(environmentName);
    if (previous) {
      throw new Error(
        `secrets ${JSON.stringify(previous)} and ${JSON.stringify(secretID)} map to the same env name ${JSON.stringify(environmentName)}`,
      );
    }
    names.set(environmentName, secretID);
  }
}

export function childEnvironment(
  parent: NodeJS.ProcessEnv,
  injected: Record<string, string>,
): NodeJS.ProcessEnv {
  const child = { ...parent };
  delete child[URL_VARIABLE];
  delete child[CREDENTIAL_VARIABLE];
  for (const [name, value] of Object.entries(injected)) child[name] = value;
  return child;
}

export async function execute(
  retriever: Retriever,
  config: Config,
  reason: string,
  secretIDs: string[],
  command: string[],
  options: ExecuteOptions = {},
): Promise<void> {
  if (command.length === 0) throw new Error("command is required");
  validateConfig(config);
  reason = normalizeRetrieveReason(reason);
  if (secretIDs.length === 0) secretIDs = Object.keys(config.env).sort();
  const injected: Record<string, string> = {};
  for (const secretID of secretIDs) {
    const environmentName = config.env[secretID];
    if (!environmentName) {
      throw new Error(
        `secret ${JSON.stringify(secretID)} has no local env mapping`,
      );
    }
    try {
      injected[environmentName] = await retriever.retrieve(
        secretID,
        reason,
        options.signal,
      );
    } catch (cause) {
      throw new Error(
        `retrieve ${JSON.stringify(secretID)}: ${message(cause)}`,
      );
    }
  }
  const environment = options.environment ?? process.env;
  const warn = options.onWarning ?? console.error;
  for (const secretID of secretIDs) {
    const environmentName = config.env[secretID];
    if (environment[environmentName] !== undefined) {
      warn(
        `environment variable ${JSON.stringify(environmentName)} is already set; overwriting it with secret ${JSON.stringify(secretID)}`,
      );
    }
  }
  await new Promise<void>((resolve, reject) => {
    const child = spawn(command[0], command.slice(1), {
      env: childEnvironment(environment, injected),
      stdio: "inherit",
      signal: options.signal,
    });
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      if (code === 0) resolve();
      else if (signal) reject(new Error(`command terminated by ${signal}`));
      else reject(new Error(`command exited with status ${code ?? 1}`));
    });
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function message(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}
