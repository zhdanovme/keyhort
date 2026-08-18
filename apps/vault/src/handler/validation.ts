import { parseBase64URL, validateStateShape } from "@keyhort/admin-core";
import type {
  SecretRecord,
  SecretWriteRequest,
  State,
} from "@keyhort/vault-api";

export function agentOwnsPending(secret: SecretRecord, actor: string): boolean {
  return (
    secret.master === null &&
    secret.owner_api_key_id === actor &&
    secret.recipients.length === 1 &&
    secret.recipients[0].api_key_id === actor
  );
}

export function decodeState(body: Uint8Array): State {
  let state: State;
  try {
    state = parseStrictJSON(body, [
      "format",
      "revision",
      "api_keys",
      "secrets",
    ]);
    validateStateShape(state);
  } catch (cause) {
    throw new Error(cause instanceof Error ? cause.message : "invalid state");
  }
  return state;
}

export function parseStrictJSON<T>(body: Uint8Array, keys: string[]): T {
  const decoded = new TextDecoder("utf-8", { fatal: true }).decode(body);
  const value = JSON.parse(decoded) as unknown;
  if (!isRecord(value) || Object.keys(value).some((key) => !keys.includes(key)))
    throw new Error("invalid JSON object");
  return value as T;
}

export function validateSecretWriteRequest(input: SecretWriteRequest): void {
  if (
    !isPositiveRevision(input.revision) ||
    !isEnvelope(input.catalog) ||
    !isEnvelope(input.value)
  )
    throw new Error("invalid secret write request");
  for (const envelope of [input.catalog, input.value]) {
    if (parseBase64URL(envelope.nonce).length !== 24)
      throw new Error("invalid nonce");
    if (parseBase64URL(envelope.ciphertext).length < 16)
      throw new Error("invalid ciphertext");
  }
}

export function isPositiveRevision(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) > 0;
}

export function isEmptyState(state: State): boolean {
  return (
    state.revision === 0 &&
    state.api_keys.length === 0 &&
    state.secrets.length === 0
  );
}

function isEnvelope(
  value: unknown,
): value is { nonce: string; ciphertext: string } {
  return (
    isRecord(value) &&
    Object.keys(value).every(
      (key) => key === "nonce" || key === "ciphertext",
    ) &&
    typeof value.nonce === "string" &&
    typeof value.ciphertext === "string"
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
