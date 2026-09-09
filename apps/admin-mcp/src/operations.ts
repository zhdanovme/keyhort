import type {
  BootstrapResult,
  SecretInput,
  SessionStatus,
  StateView,
} from "@keyhort/admin-core";

export interface AdminOperations {
  status(): SessionStatus;
  disconnect(): SessionStatus;
  connect(vaultURL: string): Promise<SessionStatus>;
  bootstrap(): Promise<BootstrapResult>;
  unlock(masterKey: string): Promise<SessionStatus>;
  view(): Promise<StateView>;
  createAPIKey(name: string): Promise<string>;
  renameAPIKey(apiKeyID: string, name: string): Promise<void>;
  setAPIKeyDisabled(apiKeyID: string, disabled: boolean): Promise<void>;
  revokeAPIKey(apiKeyID: string): Promise<void>;
  upsertSecret(secretID: string, input: SecretInput): Promise<void>;
  deleteSecret(secretID: string): Promise<void>;
}
