import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createServer } from "node:net";
import { once } from "node:events";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const entrypoint = fileURLToPath(
  new URL("../../apps/vault/dist/main.js", import.meta.url),
);

export interface VaultPaths {
  state: string;
  audit: string;
  masterPublicKey: string;
}

export interface VaultProcessOptions {
  allowedOrigins?: string;
}

export class VaultProcess {
  readonly paths: VaultPaths;
  readonly url: string;
  stdout = "";
  stderr = "";

  private constructor(
    private readonly child: ChildProcessWithoutNullStreams,
    directory: string,
    port: number,
  ) {
    this.url = `http://127.0.0.1:${port}`;
    this.paths = {
      state: join(directory, "state.json"),
      audit: join(directory, "audit.jsonl"),
      masterPublicKey: join(directory, "master-public.key"),
    };
    child.stdout.on("data", (chunk) => (this.stdout += chunk.toString()));
    child.stderr.on("data", (chunk) => (this.stderr += chunk.toString()));
  }

  static async start(
    directory: string,
    options: VaultProcessOptions = {},
  ): Promise<VaultProcess> {
    const port = await availablePort();
    const paths = {
      state: join(directory, "state.json"),
      audit: join(directory, "audit.jsonl"),
      masterPublicKey: join(directory, "master-public.key"),
    };
    const child = spawn(process.execPath, [entrypoint], {
      env: {
        ...process.env,
        KEYHORT_VAULT_LISTEN: `127.0.0.1:${port}`,
        KEYHORT_VAULT_STATE_PATH: paths.state,
        KEYHORT_VAULT_AUDIT_PATH: paths.audit,
        KEYHORT_VAULT_MASTER_PUBLIC_KEY_PATH: paths.masterPublicKey,
        KEYHORT_VAULT_CORS_ORIGINS:
          options.allowedOrigins ?? "https://admin.test",
      },
      stdio: ["pipe", "pipe", "pipe"],
    });
    const vault = new VaultProcess(child, directory, port);
    await vault.waitUntilReady();
    return vault;
  }

  async stop(): Promise<void> {
    if (this.child.exitCode !== null || this.child.signalCode !== null) return;
    const exited = once(this.child, "exit");
    this.child.kill("SIGTERM");
    const timeout = AbortSignal.timeout(5_000);
    try {
      await Promise.race([
        exited,
        new Promise<never>((_, reject) => {
          timeout.addEventListener(
            "abort",
            () => reject(new Error("Vault did not stop after SIGTERM")),
            { once: true },
          );
        }),
      ]);
    } catch (cause) {
      this.child.kill("SIGKILL");
      await exited;
      throw cause;
    }
  }

  private async waitUntilReady(): Promise<void> {
    const deadline = Date.now() + 10_000;
    while (Date.now() < deadline) {
      if (this.child.exitCode !== null) {
        if (this.stderr.includes("storage path is already owned"))
          throw new Error(
            "Vault exited during startup: storage path is already owned",
          );
        throw new Error(`Vault exited during startup (${this.child.exitCode})`);
      }
      try {
        const response = await fetch(`${this.url}/v1/state`, {
          signal: AbortSignal.timeout(250),
        });
        if (response.status === 200 || response.status === 401) return;
      } catch {
        // A bounded readiness probe is retried until the common deadline.
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    await this.stop();
    throw new Error("Vault startup timed out");
  }
}

async function availablePort(): Promise<number> {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") {
    server.close();
    throw new Error("could not allocate a test port");
  }
  const port = address.port;
  server.close();
  await once(server, "close");
  return port;
}
