import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const entrypoint = fileURLToPath(
  new URL("../../apps/admin-mcp/dist/main.js", import.meta.url),
);

export class AdminMCPProcess {
  private nextID = 1;
  private readonly pending = new Map<
    number,
    { resolve(value: unknown): void; reject(cause: Error): void }
  >();
  private wroteStderr = false;

  private constructor(private readonly child: ChildProcessWithoutNullStreams) {
    child.stderr.on("data", () => (this.wroteStderr = true));
    const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
    lines.on("line", (line) => {
      let response: {
        id?: unknown;
        result?: unknown;
        error?: { message?: unknown };
      };
      try {
        response = JSON.parse(line) as typeof response;
      } catch {
        this.failPending(new Error("Admin MCP wrote invalid JSON to stdout"));
        return;
      }
      if (typeof response.id !== "number") return;
      const pending = this.pending.get(response.id);
      if (!pending) return;
      this.pending.delete(response.id);
      if (response.error) {
        pending.reject(new Error("Admin MCP request failed"));
      } else pending.resolve(response.result);
    });
    child.once("exit", () => {
      this.failPending(new Error("Admin MCP exited unexpectedly"));
    });
  }

  static async start(): Promise<AdminMCPProcess> {
    const environment = { ...globalThis.process.env };
    delete environment.FORCE_COLOR;
    delete environment.NO_COLOR;
    const process = new AdminMCPProcess(
      spawn(globalThis.process.execPath, [entrypoint], {
        env: environment,
        stdio: ["pipe", "pipe", "pipe"],
      }),
    );
    try {
      await process.request("initialize", {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "keyhort-browser-e2e", version: "0.1.0" },
      });
      return process;
    } catch {
      await process.stop().catch(() => undefined);
      throw new Error("Admin MCP initialization failed");
    }
  }

  async tool(name: string, argumentsValue: Record<string, unknown> = {}) {
    const result = (await this.request("tools/call", {
      name,
      arguments: argumentsValue,
    })) as {
      isError?: boolean;
      content?: Array<{ text?: string }>;
      structuredContent?: unknown;
    };
    if (result.isError) throw new Error(`Admin MCP tool ${name} failed`);
    return result.structuredContent;
  }

  async stop(): Promise<void> {
    if (this.child.exitCode !== null || this.child.signalCode !== null)
      throw new Error("Admin MCP exited before cleanup");
    const exited = once(this.child, "exit");
    this.child.stdin.end();
    const timeout = AbortSignal.timeout(5_000);
    try {
      await Promise.race([
        exited,
        new Promise<never>((_, reject) => {
          timeout.addEventListener(
            "abort",
            () =>
              reject(new Error("Admin MCP did not stop after stdin closed")),
            { once: true },
          );
        }),
      ]);
    } catch (cause) {
      this.child.kill("SIGKILL");
      await exited;
      throw cause;
    }
    if (this.wroteStderr) throw new Error("Admin MCP wrote unexpected stderr");
  }

  private request(method: string, params: unknown): Promise<unknown> {
    const id = this.nextID++;
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Admin MCP request timed out: ${method}`));
      }, 10_000);
      this.pending.set(id, {
        resolve: (value) => {
          clearTimeout(timeout);
          resolve(value);
        },
        reject: (cause) => {
          clearTimeout(timeout);
          reject(cause);
        },
      });
      this.child.stdin.write(
        `${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`,
      );
    });
  }

  private failPending(cause: Error): void {
    for (const pending of this.pending.values()) pending.reject(cause);
    this.pending.clear();
  }
}
