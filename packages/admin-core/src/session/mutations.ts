import type { State } from "@keyhort/vault-api";
import {
  apiSigningSeed,
  base64URL,
  encodeAPICredential,
  encryptSecret,
  generateAPICredential,
  publicKey,
  validateSecretID,
} from "../crypto.js";
import type { MasterPayload, SecretInput } from "../types.js";

export function createAPIKey(
  master: Uint8Array,
  state: State,
  name: string,
): string {
  name = normalizeAPIKeyName(name);
  if (state.api_keys.some((item) => item.name === name))
    throw new Error(`API key name ${JSON.stringify(name)} already exists`);
  const credential = generateAPICredential(master);
  state.api_keys.push({
    api_key_id: credential.id,
    name,
    signing_public_key: base64URL(publicKey(apiSigningSeed(credential.key))),
  });
  state.api_keys.sort((left, right) =>
    compareStrings(left.api_key_id, right.api_key_id),
  );
  state.revision++;
  return encodeAPICredential(credential);
}

export function renameAPIKey(
  state: State,
  apiKeyID: string,
  name: string,
): void {
  name = normalizeAPIKeyName(name);
  const apiKey = state.api_keys.find((item) => item.api_key_id === apiKeyID);
  if (!apiKey) throw new Error(`API key ${JSON.stringify(apiKeyID)} not found`);
  if (
    state.api_keys.some(
      (item) => item.api_key_id !== apiKeyID && item.name === name,
    )
  ) {
    throw new Error(`API key name ${JSON.stringify(name)} already exists`);
  }
  apiKey.name = name;
  state.revision++;
}

export function setAPIKeyDisabled(
  state: State,
  apiKeyID: string,
  disabled: boolean,
): void {
  const apiKey = state.api_keys.find((item) => item.api_key_id === apiKeyID);
  if (!apiKey) throw new Error(`API key ${JSON.stringify(apiKeyID)} not found`);
  if ((apiKey.disabled ?? false) === disabled) return;
  apiKey.disabled = disabled;
  state.revision++;
}

export function revokeAPIKey(
  master: Uint8Array,
  state: State,
  payloads: Map<string, MasterPayload>,
  apiKeyID: string,
): void {
  const index = state.api_keys.findIndex(
    (item) => item.api_key_id === apiKeyID,
  );
  if (index < 0)
    throw new Error(`API key ${JSON.stringify(apiKeyID)} not found`);
  state.api_keys.splice(index, 1);
  for (let secretIndex = 0; secretIndex < state.secrets.length; secretIndex++) {
    const secret = state.secrets[secretIndex];
    const payload = requirePayload(payloads, secret.secret_id);
    if (!payload.recipients.includes(apiKeyID)) continue;
    const next: MasterPayload = {
      ...payload,
      revision: payload.revision + 1,
      recipients: payload.recipients.filter(
        (recipient) => recipient !== apiKeyID,
      ),
    };
    const record = encryptSecret(master, next);
    if (secret.owner_api_key_id)
      record.owner_api_key_id = secret.owner_api_key_id;
    state.secrets[secretIndex] = record;
  }
  state.revision++;
}

export function upsertSecret(
  master: Uint8Array,
  state: State,
  payloads: Map<string, MasterPayload>,
  secretID: string,
  input: SecretInput,
): void {
  validateSecretID(secretID);
  const apiIDs = new Set(state.api_keys.map((item) => item.api_key_id));
  const recipients = [...new Set(input.recipients)].sort();
  for (const recipient of recipients) {
    if (!apiIDs.has(recipient))
      throw new Error(`unknown recipient ${JSON.stringify(recipient)}`);
  }
  const existing = payloads.get(secretID);
  if (!existing && input.value === undefined) {
    throw new Error("value is required for a new secret");
  }
  const payload: MasterPayload = existing
    ? {
        ...existing,
        revision: existing.revision + 1,
        description: input.description,
        recipients,
        ...(input.value === undefined ? {} : { value: input.value }),
      }
    : {
        secret_id: secretID,
        revision: 1,
        description: input.description,
        value: input.value!,
        recipients,
      };
  const record = encryptSecret(master, payload);
  const index = state.secrets.findIndex((item) => item.secret_id === secretID);
  if (index < 0) state.secrets.push(record);
  else {
    const owner = state.secrets[index].owner_api_key_id;
    if (owner) record.owner_api_key_id = owner;
    state.secrets[index] = record;
  }
  state.secrets.sort((left, right) =>
    compareStrings(left.secret_id, right.secret_id),
  );
  state.revision++;
}

export function deleteSecret(state: State, secretID: string): void {
  const index = state.secrets.findIndex((item) => item.secret_id === secretID);
  if (index < 0)
    throw new Error(`secret ${JSON.stringify(secretID)} not found`);
  state.secrets.splice(index, 1);
  state.revision++;
}

function normalizeAPIKeyName(name: string): string {
  name = name.trim();
  if (!/^[a-z][a-z0-9_-]{0,31}$/.test(name))
    throw new Error("API key name must match ^[a-z][a-z0-9_-]{0,31}$");
  return name;
}

function requirePayload(
  payloads: Map<string, MasterPayload>,
  secretID: string,
): MasterPayload {
  const payload = payloads.get(secretID);
  if (!payload)
    throw new Error(`payload for ${JSON.stringify(secretID)} is missing`);
  return payload;
}

function compareStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}
