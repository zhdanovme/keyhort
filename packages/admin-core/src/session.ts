import type { AuditResponse, State } from "@keyhort/vault-api";
import {
  base64URL,
  encodeMaster,
  masterSigningSeed,
  parseMaster,
  publicKey,
  randomBytes,
} from "./crypto.js";
import { AdminVaultConnection } from "./session/connection.js";
import {
  createAPIKey,
  deleteSecret,
  renameAPIKey,
  revokeAPIKey,
  setAPIKeyDisabled,
  upsertSecret,
} from "./session/mutations.js";
import type {
  BootstrapResult,
  MasterPayload,
  SecretInput,
  SessionStatus,
  StateView,
} from "./types.js";
import { validateFullState } from "./validation.js";

export class AdminSession {
  private readonly connection: AdminVaultConnection;
  private master?: Uint8Array;
  private lastSeenRevision?: number;

  constructor(fetcher: typeof fetch = globalThis.fetch) {
    this.connection = new AdminVaultConnection(fetcher);
  }

  status(): SessionStatus {
    const status: SessionStatus = {
      connected: this.connection.connected,
      vault_initialized: this.connection.initialized,
      unlocked: this.master !== undefined,
    };
    if (this.connection.baseURL) status.vault_url = this.connection.baseURL;
    if (this.master) {
      status.master_public_key = base64URL(
        publicKey(masterSigningSeed(this.master)),
      );
    }
    return status;
  }

  disconnect(): SessionStatus {
    this.clearMaster();
    this.connection.reset();
    this.lastSeenRevision = undefined;
    return this.status();
  }

  async connect(vaultURL: string): Promise<SessionStatus> {
    this.disconnect();
    await this.connection.connect(vaultURL);
    return this.status();
  }

  async bootstrap(): Promise<BootstrapResult> {
    const master = randomBytes(32);
    try {
      await this.connection.bootstrap(master);
    } catch (cause) {
      master.fill(0);
      throw cause;
    }
    this.clearMaster();
    this.master = master;
    this.lastSeenRevision = 0;
    return { ...this.status(), master_key: encodeMaster(master) };
  }

  async unlock(encodedMaster: string): Promise<SessionStatus> {
    if (!this.connection.initialized)
      throw new Error("connect to an initialized Vault first");
    const master = parseMaster(encodedMaster);
    let state: State;
    try {
      state = await this.connection.getState(master);
    } catch {
      master.fill(0);
      throw new Error("master key does not unlock this Vault");
    }
    try {
      validateFullState(master, state);
    } catch (cause) {
      master.fill(0);
      throw new Error(`Vault state validation failed: ${message(cause)}`);
    }
    this.clearMaster();
    this.master = master;
    this.lastSeenRevision = state.revision;
    return this.status();
  }

  async view(): Promise<StateView> {
    const { state, payloads } = await this.loadFresh();
    this.lastSeenRevision = state.revision;
    return {
      revision: state.revision,
      api_keys: state.api_keys.map((apiKey) => ({
        id: apiKey.api_key_id,
        name: apiKey.name ?? apiKey.api_key_id,
        disabled: apiKey.disabled ?? false,
      })),
      secrets: state.secrets.map((secret) => {
        const payload = payloads.get(secret.secret_id);
        if (!payload) throw new Error("validated secret payload is missing");
        return {
          id: secret.secret_id,
          description: payload.description,
          recipients: [...payload.recipients],
          ...(secret.owner_api_key_id
            ? { owner_api_key_id: secret.owner_api_key_id }
            : {}),
          pending: secret.master === null,
        };
      }),
    };
  }

  async audit(): Promise<AuditResponse> {
    return this.connection.audit(this.requireMaster());
  }

  async createAPIKey(name: string): Promise<string> {
    const { master, state } = await this.loadForMutation();
    const credential = createAPIKey(master, state, name);
    await this.putState(master, state);
    return credential;
  }

  async renameAPIKey(apiKeyID: string, name: string): Promise<void> {
    const { master, state } = await this.loadForMutation();
    renameAPIKey(state, apiKeyID, name);
    await this.putState(master, state);
  }

  async setAPIKeyDisabled(apiKeyID: string, disabled: boolean): Promise<void> {
    const { master, state } = await this.loadForMutation();
    const revision = state.revision;
    setAPIKeyDisabled(state, apiKeyID, disabled);
    if (state.revision === revision) return;
    await this.putState(master, state);
  }

  async revokeAPIKey(apiKeyID: string): Promise<void> {
    const { master, state, payloads } = await this.loadForMutation();
    revokeAPIKey(master, state, payloads, apiKeyID);
    await this.putState(master, state);
  }

  async upsertSecret(secretID: string, input: SecretInput): Promise<void> {
    const { master, state, payloads } = await this.loadForMutation();
    upsertSecret(master, state, payloads, secretID, input);
    await this.putState(master, state);
  }

  async deleteSecret(secretID: string): Promise<void> {
    const { master, state } = await this.loadForMutation();
    deleteSecret(state, secretID);
    await this.putState(master, state);
  }

  private async loadFresh(): Promise<{
    master: Uint8Array;
    state: State;
    payloads: Map<string, MasterPayload>;
  }> {
    const master = this.requireMaster();
    const state = await this.connection.getState(master);
    let payloads: Map<string, MasterPayload>;
    try {
      payloads = validateFullState(master, state);
    } catch (cause) {
      this.clearMaster();
      this.lastSeenRevision = undefined;
      throw new Error(`Vault state validation failed: ${message(cause)}`);
    }
    return { master, state, payloads };
  }

  private async loadForMutation(): Promise<{
    master: Uint8Array;
    state: State;
    payloads: Map<string, MasterPayload>;
  }> {
    if (this.lastSeenRevision === undefined) {
      throw new Error("refresh admin state before mutation");
    }
    const loaded = await this.loadFresh();
    if (loaded.state.revision !== this.lastSeenRevision) {
      throw new Error(
        `Vault state changed from revision ${this.lastSeenRevision} to ${loaded.state.revision}; refresh before mutation`,
      );
    }
    return loaded;
  }

  private async putState(master: Uint8Array, state: State): Promise<void> {
    await this.connection.putState(master, state);
    this.lastSeenRevision = state.revision;
  }

  private requireMaster(): Uint8Array {
    if (!this.master) throw new Error("admin session is locked");
    return this.master;
  }

  private clearMaster(): void {
    this.master?.fill(0);
    this.master = undefined;
  }
}

function message(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}
