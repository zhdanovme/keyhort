import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AdminSession } from "@keyhort/admin-core";
import type { State } from "@keyhort/vault-api";
import { rethrowCleanupFailure } from "../helpers/cleanup.js";
import { VaultProcess } from "../helpers/vault-process.js";

export class AdminLifecycleFixture {
  private readonly directories: string[] = [];
  private readonly vaults: VaultProcess[] = [];

  async cleanup(): Promise<void> {
    const results = await Promise.allSettled(
      this.vaults.splice(0).map((vault) => vault.stop()),
    );
    for (const directory of this.directories.splice(0))
      rmSync(directory, { recursive: true, force: true });
    rethrowCleanupFailure(results);
  }

  async startVault(): Promise<VaultProcess> {
    const directory = mkdtempSync(join(tmpdir(), "keyhort-lifecycle-test-"));
    this.directories.push(directory);
    const vault = await VaultProcess.start(directory);
    this.vaults.push(vault);
    return vault;
  }

  async initialized() {
    const vault = await this.startVault();
    const admin = new AdminSession();
    await admin.connect(vault.url);
    const { master_key: masterKey } = await admin.bootstrap();
    return { admin, masterKey, vault };
  }
}

export function persistedState(vault: VaultProcess): State {
  return JSON.parse(readFileSync(vault.paths.state, "utf8")) as State;
}

export function secretRevision(state: State, id: string): number {
  const secret = state.secrets.find((item) => item.secret_id === id);
  if (!secret) throw new Error(`missing persisted secret ${id}`);
  return secret.revision;
}
