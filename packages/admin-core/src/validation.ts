import type { AuditResponse, Envelope, State } from "@keyhort/vault-api";
import {
  base64URL,
  decryptCatalog,
  decryptMaster,
  decryptPendingSecret,
  decryptValue,
  deriveAPIKey,
  apiSigningSeed,
  parseBase64URL,
  publicKey,
  validateSecretID,
} from "./crypto.js";
import type { MasterPayload } from "./types.js";

export function validateFullState(
  master: Uint8Array,
  state: State,
): Map<string, MasterPayload> {
  validateStateShape(state);
  for (const apiKey of state.api_keys) {
    const expected = base64URL(
      publicKey(apiSigningSeed(deriveAPIKey(master, apiKey.api_key_id))),
    );
    if (expected !== apiKey.signing_public_key) {
      throw new Error(
        `API public key mismatch for ${JSON.stringify(apiKey.api_key_id)}`,
      );
    }
  }

  const payloads = new Map<string, MasterPayload>();
  for (const secret of state.secrets) {
    let payload: MasterPayload;
    try {
      payload =
        secret.master === null
          ? decryptPendingSecret(master, secret)
          : decryptMaster(master, secret);
    } catch (cause) {
      throw new Error(
        `decrypt secret payload ${JSON.stringify(secret.secret_id)}: ${message(cause)}`,
      );
    }
    const recipients: string[] = [];
    for (const recipient of secret.recipients) {
      recipients.push(recipient.api_key_id);
      const credential = {
        id: recipient.api_key_id,
        key: deriveAPIKey(master, recipient.api_key_id),
      };
      const catalog = decryptCatalog(
        credential,
        secret.secret_id,
        secret.revision,
        recipient.catalog,
      );
      if (catalog.description !== payload.description) {
        throw new Error(
          `catalog mismatch for ${secret.secret_id}/${recipient.api_key_id}`,
        );
      }
      const value = decryptValue(
        credential,
        secret.secret_id,
        secret.revision,
        recipient.value,
      );
      if (value.value !== payload.value) {
        throw new Error(
          `value mismatch for ${secret.secret_id}/${recipient.api_key_id}`,
        );
      }
    }
    if (!equalStrings(recipients.sort(), [...payload.recipients].sort())) {
      throw new Error(
        `recipient graph mismatch for ${JSON.stringify(secret.secret_id)}`,
      );
    }
    payloads.set(secret.secret_id, payload);
  }
  return payloads;
}

export function validateStateShape(state: State): void {
  assertObject(state, ["format", "revision", "api_keys", "secrets"], "state");
  if (state.format !== "keyhort-state-v1")
    throw new Error("invalid state format");
  if (!Number.isSafeInteger(state.revision) || state.revision < 0) {
    throw new Error("invalid state revision");
  }
  if (!Array.isArray(state.api_keys) || !Array.isArray(state.secrets)) {
    throw new Error("invalid state collections");
  }
  const apiIDs = new Set<string>();
  const apiNames = new Set<string>();
  for (const apiKey of state.api_keys) {
    assertObject(
      apiKey,
      ["api_key_id", "name", "disabled", "signing_public_key"],
      "API key",
    );
    if (
      typeof apiKey.api_key_id !== "string" ||
      typeof apiKey.signing_public_key !== "string" ||
      !apiKey.api_key_id ||
      !apiKey.signing_public_key ||
      apiIDs.has(apiKey.api_key_id)
    ) {
      throw new Error("invalid or duplicate API key");
    }
    if (apiKey.disabled !== undefined && typeof apiKey.disabled !== "boolean") {
      throw new Error("invalid API key disabled state");
    }
    if (apiKey.name !== undefined) {
      if (
        typeof apiKey.name !== "string" ||
        !/^[a-z][a-z0-9_-]{0,31}$/.test(apiKey.name) ||
        apiNames.has(apiKey.name)
      ) {
        throw new Error("invalid or duplicate API key name");
      }
      apiNames.add(apiKey.name);
    }
    apiIDs.add(apiKey.api_key_id);
    assertEncodedLength(apiKey.signing_public_key, 32, "API public key");
  }
  const secretIDs = new Set<string>();
  for (const secret of state.secrets) {
    assertObject(
      secret,
      ["secret_id", "revision", "owner_api_key_id", "master", "recipients"],
      "secret",
    );
    if (
      typeof secret.secret_id !== "string" ||
      (secret.owner_api_key_id !== undefined &&
        typeof secret.owner_api_key_id !== "string") ||
      !Array.isArray(secret.recipients)
    ) {
      throw new Error("invalid secret record");
    }
    validateSecretID(secret.secret_id);
    if (!Number.isSafeInteger(secret.revision) || secret.revision <= 0) {
      throw new Error(
        `secret ${JSON.stringify(secret.secret_id)} has invalid revision`,
      );
    }
    if (secretIDs.has(secret.secret_id)) throw new Error("duplicate secret id");
    secretIDs.add(secret.secret_id);
    if (secret.master !== null) validateEnvelope(secret.master);
    const recipients = new Set<string>();
    for (const recipient of secret.recipients) {
      assertObject(recipient, ["api_key_id", "catalog", "value"], "recipient");
      if (
        typeof recipient.api_key_id !== "string" ||
        !apiIDs.has(recipient.api_key_id) ||
        recipients.has(recipient.api_key_id)
      ) {
        throw new Error(
          `secret ${JSON.stringify(secret.secret_id)} has invalid recipient`,
        );
      }
      recipients.add(recipient.api_key_id);
      validateEnvelope(recipient.catalog);
      validateEnvelope(recipient.value);
    }
    if (secret.master === null) {
      if (
        !secret.owner_api_key_id ||
        !apiIDs.has(secret.owner_api_key_id) ||
        secret.recipients.length !== 1 ||
        secret.recipients[0].api_key_id !== secret.owner_api_key_id
      ) {
        throw new Error(
          `pending secret ${JSON.stringify(secret.secret_id)} has invalid owner`,
        );
      }
    }
  }
}

export function validateAuditResponse(
  value: unknown,
): asserts value is AuditResponse {
  assertObject(value, ["events"], "audit response");
  if (!Array.isArray(value.events) || value.events.length > 200) {
    throw new Error("invalid audit events");
  }
  const results = new Set([
    "allowed",
    "denied",
    "not_found",
    "invalid_reason",
    "invalid_signature",
  ]);
  for (const event of value.events) {
    assertObject(
      event,
      [
        "timestamp",
        "request_id",
        "actor_id",
        "actor_name",
        "actor_trusted",
        "secret_id",
        "reason",
        "state_revision",
        "secret_revision",
        "result",
      ],
      "audit event",
    );
    if (
      typeof event.timestamp !== "string" ||
      !Number.isFinite(Date.parse(event.timestamp)) ||
      typeof event.request_id !== "string" ||
      event.request_id === "" ||
      typeof event.actor_id !== "string" ||
      typeof event.actor_name !== "string" ||
      typeof event.actor_trusted !== "boolean" ||
      typeof event.secret_id !== "string" ||
      typeof event.reason !== "string" ||
      !Number.isSafeInteger(event.state_revision) ||
      (event.state_revision as number) < 0 ||
      (event.secret_revision !== undefined &&
        (!Number.isSafeInteger(event.secret_revision) ||
          (event.secret_revision as number) < 1)) ||
      typeof event.result !== "string" ||
      !results.has(event.result)
    ) {
      throw new Error("invalid audit event");
    }
  }
}

function validateEnvelope(envelope: Envelope): void {
  assertObject(envelope, ["nonce", "ciphertext"], "envelope");
  if (
    typeof envelope.nonce !== "string" ||
    typeof envelope.ciphertext !== "string"
  ) {
    throw new Error("invalid envelope");
  }
  assertEncodedLength(envelope.nonce, 24, "nonce");
  if (parseBase64URL(envelope.ciphertext).length < 16)
    throw new Error("invalid ciphertext");
}

function assertEncodedLength(
  value: string,
  length: number,
  name: string,
): void {
  if (parseBase64URL(value).length !== length)
    throw new Error(`invalid ${name}`);
}

function equalStrings(left: string[], right: string[]): boolean {
  return (
    left.length === right.length &&
    left.every((value, index) => value === right[index])
  );
}

function message(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

function assertObject(
  value: unknown,
  allowedKeys: string[],
  name: string,
): asserts value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`invalid ${name}`);
  }
  const extra = Object.keys(value).find((key) => !allowedKeys.includes(key));
  if (extra)
    throw new Error(`${name} contains unknown field ${JSON.stringify(extra)}`);
}
