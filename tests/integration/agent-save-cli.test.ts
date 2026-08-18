import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { AdminSession } from "@keyhort/admin-core";
import { KeyhortClient } from "@keyhort/client";
import { rethrowCleanupFailure } from "../helpers/cleanup.js";
import { assertNoSensitiveText } from "../helpers/sensitive.js";
import { VaultProcess } from "../helpers/vault-process.js";

const entrypoint = fileURLToPath(
  new URL("../../apps/client-mcp/dist/main.js", import.meta.url),
);
const directories: string[] = [];
const vaults: VaultProcess[] = [];

afterEach(async () => {
  const results = await Promise.allSettled(
    vaults.splice(0).map((vault) => vault.stop()),
  );
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
  rethrowCleanupFailure(results);
});

describe("production agent save CLI", () => {
  it("[PEN-03] preserves stdin semantics and rejects unsafe input before mutation", async () => {
    const directory = mkdtempSync(join(tmpdir(), "keyhort-agent-save-test-"));
    directories.push(directory);
    const vault = await VaultProcess.start(directory);
    vaults.push(vault);
    const admin = new AdminSession();
    await admin.connect(vault.url);
    await admin.bootstrap();
    const credential = await admin.createAPIKey("stdin-agent");
    const client = new KeyhortClient(vault.url, credential);
    const environment = {
      ...process.env,
      KEYHORT_URL: vault.url,
      KEYHORT_API_KEY: credential,
    };

    const validCases: Array<{
      id: string;
      input: Buffer;
      expected: string;
    }> = [
      {
        id: "stdin-lf",
        input: Buffer.from("first line\nsecond line\n"),
        expected: "first line\nsecond line",
      },
      {
        id: "stdin-crlf",
        input: Buffer.from("windows value\r\n"),
        expected: "windows value",
      },
      {
        id: "stdin-one-ending",
        input: Buffer.from("keep one newline\n\n"),
        expected: "keep one newline\n",
      },
      { id: "stdin-empty", input: Buffer.alloc(0), expected: "" },
    ];
    for (const fixture of validCases) {
      const result = runSave(
        fixture.id,
        ["--stdin"],
        fixture.input,
        environment,
        directory,
      );
      assertNoSensitiveText(
        result.stdout + result.stderr,
        [credential, fixture.expected],
        "save CLI output exposed credential or plaintext",
      );
      expect(result.status, "save CLI should succeed").toBe(0);
      expect(result.stderr === "", "save CLI wrote stderr").toBe(true);
      const output = JSON.parse(result.stdout) as Record<string, unknown>;
      expect(output).toMatchObject({
        id: fixture.id,
        revision: 1,
        saved: true,
      });
      expect(output).not.toHaveProperty("value");
      await expect(
        client.retrieve(fixture.id, `verify ${fixture.id}`),
      ).resolves.toBe(fixture.expected);
    }

    const beforeInvalid = await admin.view();
    const oversizeCanary = "oversize-sensitive-canary";
    const invalidCases: Array<{
      id: string;
      args: string[];
      input: Buffer;
      environment?: NodeJS.ProcessEnv;
    }> = [
      {
        id: "stdin-invalid-utf8",
        args: ["--stdin"],
        input: Buffer.from([0xff, 0xfe]),
      },
      {
        id: "stdin-oversize",
        args: ["--stdin"],
        input: Buffer.concat([
          Buffer.from(oversizeCanary),
          Buffer.alloc((1 << 20) + 1 - Buffer.byteLength(oversizeCanary), 0x61),
        ]),
      },
      { id: "stdin-missing-mode", args: [], input: Buffer.from("secret") },
      {
        id: "stdin-ambiguous",
        args: ["--stdin", "--env", "SAVE_VALUE"],
        input: Buffer.from("secret"),
      },
      {
        id: "stdin-value-flag",
        args: ["--value", "forbidden-value-argument"],
        input: Buffer.alloc(0),
      },
      {
        id: "stdin-unset-env",
        args: ["--env", "UNSET_SAVE_VALUE"],
        input: Buffer.alloc(0),
        environment: { ...environment, UNSET_SAVE_VALUE: undefined },
      },
    ];
    for (const fixture of invalidCases) {
      const result = runSave(
        fixture.id,
        fixture.args,
        fixture.input,
        fixture.environment ?? environment,
        directory,
      );
      expect(result.status).not.toBe(0);
      assertNoSensitiveText(
        result.stdout + result.stderr,
        [credential, oversizeCanary, "forbidden-value-argument"],
        "rejected save CLI output exposed sensitive input",
      );
      expect(result.stdout === "", "rejected save CLI wrote stdout").toBe(true);
    }
    await expect(admin.view()).resolves.toEqual(beforeInvalid);
  });
});

function runSave(
  id: string,
  inputArgs: string[],
  input: Buffer,
  environment: NodeJS.ProcessEnv,
  cwd: string,
) {
  return spawnSync(
    process.execPath,
    [
      entrypoint,
      "save",
      id,
      "--description",
      `description for ${id}`,
      ...inputArgs,
    ],
    {
      cwd,
      env: environment,
      input,
      encoding: "utf8",
      maxBuffer: 4 << 20,
      timeout: 10_000,
    },
  );
}
