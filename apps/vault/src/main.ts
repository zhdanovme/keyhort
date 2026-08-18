#!/usr/bin/env node
import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { parseBase64URL } from "@keyhort/admin-core";
import { VaultHandler } from "./handler.js";
import {
  FileAudit,
  FileMasterKeyStore,
  FileStore,
  StorageLease,
} from "./storage.js";

export function startVault(environment: NodeJS.ProcessEnv = process.env) {
  const listen = environment.KEYHORT_VAULT_LISTEN || ":8080";
  const statePath = environment.KEYHORT_VAULT_STATE_PATH || "./data/state.json";
  const auditPath =
    environment.KEYHORT_VAULT_AUDIT_PATH || "./data/retrieval.jsonl";
  const masterPublicKeyPath =
    environment.KEYHORT_VAULT_MASTER_PUBLIC_KEY_PATH ||
    "./data/master-public.key";
  const lease = StorageLease.acquire([
    statePath,
    auditPath,
    masterPublicKeyPath,
  ]);
  try {
    const store = new FileStore(statePath);
    const audit = new FileAudit(auditPath);
    const masterKeys = new FileMasterKeyStore(masterPublicKeyPath);
    const configured = environment.KEYHORT_MASTER_PUBLIC_KEY;
    if (configured) {
      const publicKey = parseBase64URL(configured);
      if (publicKey.length !== 32)
        throw new Error("invalid KEYHORT_MASTER_PUBLIC_KEY");
      const current = masterKeys.get();
      if (current && !timingSafeEqual(current, publicKey)) {
        throw new Error(
          "configured master public key differs from persisted vault identity",
        );
      }
      if (!current) masterKeys.initialize(publicKey);
    }
    const handler = new VaultHandler({
      masterKeys,
      store,
      audit,
      allowedOrigins: splitList(
        environment.KEYHORT_VAULT_CORS_ORIGINS ||
          "http://127.0.0.1:5173,http://localhost:5173",
      ),
    });
    const server = createServer((request, response) => {
      handler.serve(request, response).catch((cause: unknown) => {
        console.error("vault request failed", cause);
        if (!response.headersSent) {
          response.writeHead(500, { "Content-Type": "application/json" });
          response.end(
            `${JSON.stringify({ error: "internal server error" })}\n`,
          );
        } else response.destroy();
      });
    });
    server.once("close", () => lease.release());
    const target = parseListen(listen);
    server.listen(target.port, target.host, () => {
      console.log(
        `keyhort vault listening address=${listen} initialized=${masterKeys.get() !== undefined}`,
      );
    });
    return server;
  } catch (cause) {
    lease.release();
    throw cause;
  }
}

function splitList(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function parseListen(value: string): { host?: string; port: number } {
  const separator = value.lastIndexOf(":");
  const host = separator < 0 ? "" : value.slice(0, separator);
  const rawPort = separator < 0 ? value : value.slice(separator + 1);
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 0 || port > 65_535)
    throw new Error(`invalid KEYHORT_VAULT_LISTEN ${JSON.stringify(value)}`);
  return {
    ...(host ? { host: host.replace(/^\[|\]$/g, "") } : {}),
    port,
  };
}

try {
  const server = startVault();
  let stopping = false;
  const shutdown = () => {
    if (stopping) return;
    stopping = true;
    server.close((cause) => {
      if (cause) {
        console.error("vault shutdown failed", cause);
        process.exitCode = 1;
      }
    });
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
} catch (cause) {
  console.error(cause instanceof Error ? cause.message : String(cause));
  process.exitCode = 1;
}
