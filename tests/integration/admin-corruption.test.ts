import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { AdminSession, parseAPICredential } from "@keyhort/admin-core";
import type { State } from "@keyhort/vault-api";
import { rethrowCleanupFailure } from "../helpers/cleanup.js";
import { assertNoSensitiveText } from "../helpers/sensitive.js";
import { VaultProcess } from "../helpers/vault-process.js";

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

describe("admin corruption handling", () => {
  it("[COR-01] rejects tampered encrypted state without repairing persisted bytes", async () => {
    const baseDirectory = temporaryDirectory("base");
    const baseVault = await startVault(baseDirectory);
    const admin = new AdminSession();
    await admin.connect(baseVault.url);
    const { master_key: masterKey } = await admin.bootstrap();
    const credential = await admin.createAPIKey("corruption-agent");
    const apiID = parseAPICredential(credential).id;
    const valueCanary = "corruption-value-canary-R4mW7qL2";
    const descriptionCanary = "corruption-description-canary";
    await admin.upsertSecret("corruption-secret", {
      description: descriptionCanary,
      value: valueCanary,
      recipients: [apiID],
    });
    await baseVault.stop();

    const mutations: Array<{
      name: string;
      apply(state: State): void;
    }> = [
      {
        name: "ciphertext",
        apply(state) {
          const master = requiredMaster(state);
          master.ciphertext = flipBase64URL(master.ciphertext);
        },
      },
      {
        name: "nonce",
        apply(state) {
          const master = requiredMaster(state);
          master.nonce = flipBase64URL(master.nonce);
        },
      },
      {
        name: "outer-revision",
        apply(state) {
          state.secrets[0].revision++;
        },
      },
      {
        name: "recipient-graph",
        apply(state) {
          state.secrets[0].recipients = [];
        },
      },
    ];

    for (const mutation of mutations) {
      const directory = temporaryDirectory(mutation.name);
      cpSync(baseDirectory, directory, { recursive: true });
      const statePath = join(directory, "state.json");
      const state = JSON.parse(readFileSync(statePath, "utf8")) as State;
      mutation.apply(state);
      const tamperedBytes = JSON.stringify(state);
      writeFileSync(statePath, tamperedBytes, { mode: 0o600 });

      const vault = await startVault(directory);
      const corruptedAdmin = new AdminSession();
      await corruptedAdmin.connect(vault.url);
      const error = await captureError(corruptedAdmin.unlock(masterKey));
      expect(error.message).toContain("validation failed");
      assertNoSensitiveText(
        error.message,
        [masterKey, credential, valueCanary, descriptionCanary],
        "corruption error exposed sensitive material",
      );
      expect(corruptedAdmin.status().unlocked).toBe(false);
      await expect(corruptedAdmin.view()).rejects.toThrow("locked");
      expect(readFileSync(statePath, "utf8")).toBe(tamperedBytes);
      assertNoSensitiveText(
        vault.stdout + vault.stderr,
        [masterKey, credential, valueCanary, descriptionCanary],
        "Vault diagnostics exposed corrupted-state sensitive material",
      );
      await vault.stop();
    }
  });
});

function requiredMaster(state: State) {
  const master = state.secrets[0]?.master;
  if (!master) throw new Error("fixture has no managed master envelope");
  return master;
}

function flipBase64URL(value: string): string {
  if (value.length === 0)
    throw new Error("cannot mutate an empty encoded value");
  return `${value[0] === "A" ? "B" : "A"}${value.slice(1)}`;
}

function temporaryDirectory(name: string): string {
  const directory = mkdtempSync(join(tmpdir(), `keyhort-corruption-${name}-`));
  directories.push(directory);
  return directory;
}

async function startVault(directory: string): Promise<VaultProcess> {
  const vault = await VaultProcess.start(directory);
  vaults.push(vault);
  return vault;
}

async function captureError(promise: Promise<unknown>): Promise<Error> {
  try {
    await promise;
  } catch (cause) {
    return cause instanceof Error ? cause : new Error(String(cause));
  }
  throw new Error("operation unexpectedly succeeded");
}
