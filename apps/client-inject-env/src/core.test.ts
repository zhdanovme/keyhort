import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  childEnvironment,
  execute,
  loadConfig,
  validateConfig,
} from "./core.js";

const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

describe("inject-env client", () => {
  it("loads strict TOML and rejects duplicate or reserved mappings", () => {
    const directory = temporaryDirectory();
    const path = join(directory, "agent.toml");
    writeFileSync(path, '[env]\ngithub = "GITHUB_TOKEN"\n');
    expect(loadConfig(path)).toEqual({ env: { github: "GITHUB_TOKEN" } });
    expect(() =>
      validateConfig({ env: { one: "TOKEN", two: "TOKEN" } }),
    ).toThrow("same env name");
    expect(() =>
      validateConfig({ env: { github: "KEYHORT_API_KEY" } }),
    ).toThrow("reserved");
  });

  it("scrubs Keyhort credentials from the child environment", () => {
    expect(
      childEnvironment(
        { KEEP: "yes", KEYHORT_URL: "url", KEYHORT_API_KEY: "credential" },
        { TOKEN: "secret" },
      ),
    ).toEqual({ KEEP: "yes", TOKEN: "secret" });
  });

  it("retrieves every value before spawning the child", async () => {
    const directory = temporaryDirectory();
    const marker = join(directory, "spawned");
    const retriever = {
      retrieve: vi
        .fn()
        .mockResolvedValueOnce("first")
        .mockRejectedValueOnce(new Error("unavailable")),
    };
    await expect(
      execute(
        retriever,
        { env: { one: "ONE", two: "TWO" } },
        "run tests",
        [],
        [
          process.execPath,
          "-e",
          `require('fs').writeFileSync(${JSON.stringify(marker)}, 'yes')`,
        ],
      ),
    ).rejects.toThrow("unavailable");
    expect(existsSync(marker)).toBe(false);
    expect(retriever.retrieve).toHaveBeenCalledTimes(2);
  });

  it("injects selected values into a successful child", async () => {
    const retriever = { retrieve: vi.fn(async () => "secret") };
    await expect(
      execute(
        retriever,
        { env: { github: "GITHUB_TOKEN" } },
        "run tests",
        ["github"],
        [
          process.execPath,
          "-e",
          "if (process.env.GITHUB_TOKEN !== 'secret' || process.env.KEYHORT_API_KEY) process.exit(2)",
        ],
        { environment: { KEYHORT_API_KEY: "credential", KEYHORT_URL: "url" } },
      ),
    ).resolves.toBeUndefined();
  });

  it("warns before overwriting a mapped parent environment variable", async () => {
    const warnings: string[] = [];
    const retriever = { retrieve: vi.fn(async () => "new-secret") };
    await execute(
      retriever,
      { env: { github: "GITHUB_TOKEN" } },
      "run tests",
      ["github"],
      [
        process.execPath,
        "-e",
        "if (process.env.GITHUB_TOKEN !== 'new-secret') process.exit(2)",
      ],
      {
        environment: { GITHUB_TOKEN: "old-secret" },
        onWarning: (warning) => warnings.push(warning),
      },
    );
    expect(warnings).toEqual([
      'environment variable "GITHUB_TOKEN" is already set; overwriting it with secret "github"',
    ]);
    expect(warnings.join(" ")).not.toContain("old-secret");
    expect(warnings.join(" ")).not.toContain("new-secret");
  });
});

function temporaryDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), "keyhort-inject-test-"));
  directories.push(directory);
  return directory;
}
