import { xchacha20poly1305 } from "@noble/ciphers/chacha";
import type { Envelope, SecretRecord } from "@keyhort/vault-api";
import type {
  APICredential,
  CatalogPayload,
  MasterPayload,
  ValuePayload,
} from "../types.js";
import { canonicalJSON } from "./canonical.js";
import {
  assertLength,
  base64URL,
  decodeUTF8,
  parseBase64URL,
  randomBytes,
  utf8,
} from "./encoding.js";
import { apiDataKey, deriveAPIKey, masterDataKey } from "./keys.js";
import {
  sortedUnique,
  validateRevision,
  validateSecretID,
} from "./validation.js";

export function encryptSecret(
  master: Uint8Array,
  input: MasterPayload,
): SecretRecord {
  validateSecretID(input.secret_id);
  validateRevision(input.revision);
  const payload: MasterPayload = {
    ...input,
    recipients: sortedUnique(input.recipients),
  };
  const masterEnvelope = sealJSON(
    masterDataKey(master),
    masterAAD(payload.secret_id, payload.revision),
    payload,
  );
  return {
    secret_id: payload.secret_id,
    revision: payload.revision,
    master: masterEnvelope,
    recipients: payload.recipients.map((id) => {
      const dataKey = apiDataKey(deriveAPIKey(master, id));
      return {
        api_key_id: id,
        catalog: sealJSON(
          dataKey,
          catalogAAD(id, payload.secret_id, payload.revision),
          {
            secret_id: payload.secret_id,
            revision: payload.revision,
            description: payload.description,
          } satisfies CatalogPayload,
        ),
        value: sealJSON(
          dataKey,
          valueAAD(id, payload.secret_id, payload.revision),
          {
            secret_id: payload.secret_id,
            revision: payload.revision,
            value: payload.value,
          } satisfies ValuePayload,
        ),
      };
    }),
  };
}

export function encryptPendingSecret(
  credential: APICredential,
  secretID: string,
  revision: number,
  description: string,
  value: string,
): SecretRecord {
  validateSecretID(secretID);
  validateRevision(revision);
  if (!credential.id) throw new Error("API identity is required");
  const dataKey = apiDataKey(credential.key);
  return {
    secret_id: secretID,
    revision,
    owner_api_key_id: credential.id,
    master: null,
    recipients: [
      {
        api_key_id: credential.id,
        catalog: sealJSON(
          dataKey,
          catalogAAD(credential.id, secretID, revision),
          {
            secret_id: secretID,
            revision,
            description,
          } satisfies CatalogPayload,
        ),
        value: sealJSON(dataKey, valueAAD(credential.id, secretID, revision), {
          secret_id: secretID,
          revision,
          value,
        } satisfies ValuePayload),
      },
    ],
  };
}

export function decryptMaster(
  master: Uint8Array,
  record: SecretRecord,
): MasterPayload {
  if (record.master === null)
    throw new Error("pending secret has no master payload");
  const payload = openJSON<MasterPayload>(
    masterDataKey(master),
    masterAAD(record.secret_id, record.revision),
    record.master,
  );
  assertMasterPayload(payload);
  if (
    payload.secret_id !== record.secret_id ||
    payload.revision !== record.revision
  ) {
    throw new Error("master payload identity mismatch");
  }
  return payload;
}

export function decryptPendingSecret(
  master: Uint8Array,
  record: SecretRecord,
): MasterPayload {
  if (
    record.master !== null ||
    !record.owner_api_key_id ||
    record.recipients.length !== 1 ||
    record.recipients[0].api_key_id !== record.owner_api_key_id
  ) {
    throw new Error("invalid pending secret ownership");
  }
  const credential = {
    id: record.owner_api_key_id,
    key: deriveAPIKey(master, record.owner_api_key_id),
  };
  const recipient = record.recipients[0];
  const catalog = decryptCatalog(
    credential,
    record.secret_id,
    record.revision,
    recipient.catalog,
  );
  const value = decryptValue(
    credential,
    record.secret_id,
    record.revision,
    recipient.value,
  );
  return {
    secret_id: record.secret_id,
    revision: record.revision,
    description: catalog.description,
    value: value.value,
    recipients: [credential.id],
  };
}

export function decryptCatalog(
  credential: APICredential,
  secretID: string,
  revision: number,
  envelope: Envelope,
): CatalogPayload {
  const payload = openJSON<CatalogPayload>(
    apiDataKey(credential.key),
    catalogAAD(credential.id, secretID, revision),
    envelope,
  );
  assertCatalogPayload(payload);
  if (payload.secret_id !== secretID || payload.revision !== revision) {
    throw new Error("catalog payload identity mismatch");
  }
  return payload;
}

export function decryptValue(
  credential: APICredential,
  secretID: string,
  revision: number,
  envelope: Envelope,
): ValuePayload {
  const payload = openJSON<ValuePayload>(
    apiDataKey(credential.key),
    valueAAD(credential.id, secretID, revision),
    envelope,
  );
  assertValuePayload(payload);
  if (payload.secret_id !== secretID || payload.revision !== revision) {
    throw new Error("value payload identity mismatch");
  }
  return payload;
}

function sealJSON(key: Uint8Array, aad: string, value: unknown): Envelope {
  const nonce = randomBytes(24);
  const plaintext = utf8(canonicalJSON(value));
  const ciphertext = xchacha20poly1305(key, nonce, utf8(aad)).encrypt(
    plaintext,
  );
  return { nonce: base64URL(nonce), ciphertext: base64URL(ciphertext) };
}

function openJSON<T>(key: Uint8Array, aad: string, envelope: Envelope): T {
  const nonce = parseBase64URL(envelope.nonce);
  assertLength(nonce, 24, "nonce");
  const ciphertext = parseBase64URL(envelope.ciphertext);
  if (ciphertext.length < 16) throw new Error("invalid ciphertext");
  let plaintext: Uint8Array;
  try {
    plaintext = xchacha20poly1305(key, nonce, utf8(aad)).decrypt(ciphertext);
  } catch {
    throw new Error("payload authentication failed");
  }
  try {
    return JSON.parse(decodeUTF8(plaintext)) as T;
  } catch {
    throw new Error("invalid payload");
  }
}

function masterAAD(secretID: string, revision: number): string {
  return `keyhort/master/v1\n${secretID}\n${revision}\n`;
}

function catalogAAD(
  apiKeyID: string,
  secretID: string,
  revision: number,
): string {
  return `keyhort/catalog/v1\n${apiKeyID}\n${secretID}\n${revision}\n`;
}

function valueAAD(
  apiKeyID: string,
  secretID: string,
  revision: number,
): string {
  return `keyhort/value/v1\n${apiKeyID}\n${secretID}\n${revision}\n`;
}

function assertMasterPayload(value: unknown): asserts value is MasterPayload {
  const payload = assertRecord(value);
  if (
    typeof payload.secret_id !== "string" ||
    !Number.isSafeInteger(payload.revision) ||
    typeof payload.description !== "string" ||
    typeof payload.value !== "string" ||
    !Array.isArray(payload.recipients) ||
    !payload.recipients.every((item) => typeof item === "string")
  ) {
    throw new Error("invalid master payload");
  }
}

function assertCatalogPayload(value: unknown): asserts value is CatalogPayload {
  const payload = assertRecord(value);
  if (
    typeof payload.secret_id !== "string" ||
    !Number.isSafeInteger(payload.revision) ||
    typeof payload.description !== "string"
  ) {
    throw new Error("invalid catalog payload");
  }
}

function assertValuePayload(value: unknown): asserts value is ValuePayload {
  const payload = assertRecord(value);
  if (
    typeof payload.secret_id !== "string" ||
    !Number.isSafeInteger(payload.revision) ||
    typeof payload.value !== "string"
  ) {
    throw new Error("invalid value payload");
  }
}

function assertRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("invalid payload");
  }
  return value as Record<string, unknown>;
}
