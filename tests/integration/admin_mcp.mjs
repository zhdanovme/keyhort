import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const vaultURL = process.argv[2];
const credentialPath = process.argv[3];
if (!vaultURL) throw new Error("Vault URL argument is required");

const serverPath = fileURLToPath(
  new URL("../../apps/admin-mcp/dist/main.js", import.meta.url),
);
const server = spawn(process.execPath, [serverPath], {
  stdio: ["pipe", "pipe", "pipe"],
});
let nextID = 1;
const pending = new Map();
let wroteStderr = false;
server.stderr.on("data", () => (wroteStderr = true));

const responses = createInterface({
  input: server.stdout,
  crlfDelay: Infinity,
});
responses.on("line", (line) => {
  let response;
  try {
    response = JSON.parse(line);
  } catch {
    failPending(new Error("admin MCP wrote invalid JSON to stdout"));
    return;
  }
  const resolver = pending.get(response.id);
  if (!resolver) return;
  pending.delete(response.id);
  if (response.error) resolver.reject(new Error(response.error.message));
  else resolver.resolve(response.result);
});
server.once("exit", () =>
  failPending(new Error("admin MCP exited unexpectedly")),
);

function request(method, params) {
  const id = nextID++;
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`admin MCP request timed out: ${method}`));
    }, 10_000);
    pending.set(id, {
      resolve(value) {
        clearTimeout(timeout);
        resolve(value);
      },
      reject(cause) {
        clearTimeout(timeout);
        reject(cause);
      },
    });
    server.stdin.write(
      `${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`,
    );
  });
}

function failPending(cause) {
  for (const resolver of pending.values()) resolver.reject(cause);
  pending.clear();
}

async function tool(name, args = {}) {
  const result = await request("tools/call", { name, arguments: args });
  if (result.isError)
    throw new Error(result.content?.[0]?.text ?? "admin tool failed");
  return result.structuredContent;
}

try {
  const initialized = await request("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "keyhort-integration", version: "0.1.0" },
  });
  if (!initialized.instructions.includes("full Keyhort administrator")) {
    throw new Error("admin MCP did not advertise full-authority risk");
  }
  const listed = await request("tools/list", {});
  if (listed.tools.length !== 12)
    throw new Error("admin MCP tool surface mismatch");

  const connected = await tool("admin_connect", { vault_url: vaultURL });
  if (connected.vault_initialized)
    throw new Error("test Vault was already initialized");
  const bootstrapped = await tool("admin_bootstrap");
  if (!bootstrapped.master_key?.startsWith("keyhort-master1.")) {
    throw new Error("admin MCP did not return the one-time master key");
  }
  const created = await tool("admin_create_api_key", {
    name: "integration-agent",
  });
  if (credentialPath)
    writeFileSync(credentialPath, created.credential, { mode: 0o600 });
  const apiKeyID = created.credential.split(".")[1];
  await tool("admin_upsert_secret", {
    secret_id: "github",
    description: "repository token",
    value: "browser-admin-secret-value",
    recipients: [apiKeyID],
  });
  const state = await tool("admin_get_state");
  if (
    state.revision !== 2 ||
    state.api_keys.length !== 1 ||
    state.api_keys[0].name !== "integration-agent" ||
    state.secrets.length !== 1 ||
    state.secrets[0].description !== "repository token" ||
    "value" in state.secrets[0]
  ) {
    throw new Error("unexpected admin MCP state view");
  }
  const status = await tool("admin_status");
  if ("master_key" in status)
    throw new Error("admin status repeated the master key");
  await tool("admin_disconnect");
} finally {
  await stopServer();
  if (wroteStderr) throw new Error("admin MCP wrote unexpected stderr");
}

async function stopServer() {
  if (server.exitCode !== null || server.signalCode !== null)
    throw new Error("admin MCP exited before cleanup");
  const exited = new Promise((resolve) => server.once("exit", resolve));
  server.stdin.end();
  let timeout;
  try {
    await Promise.race([
      exited,
      new Promise((_, reject) => {
        timeout = setTimeout(
          () => reject(new Error("admin MCP did not stop after stdin closed")),
          5_000,
        );
      }),
    ]);
  } catch (cause) {
    server.kill("SIGKILL");
    await exited;
    throw cause;
  } finally {
    clearTimeout(timeout);
  }
}
