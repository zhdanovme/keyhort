#!/usr/bin/env node
import { serveAdminMCP } from "./server.js";

serveAdminMCP(process.stdin, process.stdout).catch((cause: unknown) => {
  const message = cause instanceof Error ? cause.message : String(cause);
  process.stderr.write(`keyhort admin MCP stopped: ${message}\n`);
  process.exitCode = 1;
});
