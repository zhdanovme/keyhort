export interface SessionStatus {
  connected: boolean;
  vault_url?: string;
  vault_initialized: boolean;
  unlocked: boolean;
  master_public_key?: string;
}

export interface BootstrapResult extends SessionStatus {
  master_key: string;
}

export interface APIKeyView {
  id: string;
  name: string;
  disabled: boolean;
}

export interface SecretView {
  id: string;
  description: string;
  recipients: string[];
  owner_api_key_id?: string;
  pending: boolean;
}

export interface StateView {
  revision: number;
  api_keys: APIKeyView[];
  secrets: SecretView[];
}

export interface SecretInput {
  description: string;
  value?: string;
  recipients: string[];
}

export interface MasterPayload {
  secret_id: string;
  revision: number;
  description: string;
  value: string;
  recipients: string[];
}

export interface CatalogPayload {
  secret_id: string;
  revision: number;
  description: string;
}

export interface ValuePayload {
  secret_id: string;
  revision: number;
  value: string;
}

export interface APICredential {
  id: string;
  key: Uint8Array;
}
