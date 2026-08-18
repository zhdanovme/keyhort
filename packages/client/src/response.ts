import type {
  CatalogResponse,
  RetrieveResponse,
  SecretWriteResponse,
} from "@keyhort/vault-api";

export function assertCatalogResponse(
  value: unknown,
): asserts value is CatalogResponse {
  if (
    !isRecord(value) ||
    !isRevision(value.state_revision, true) ||
    !Array.isArray(value.items)
  )
    throw new Error("decode keyhort response: invalid catalog");
  for (const item of value.items) {
    if (
      !isRecord(item) ||
      typeof item.secret_id !== "string" ||
      !isRevision(item.secret_revision) ||
      typeof item.nonce !== "string" ||
      typeof item.ciphertext !== "string"
    )
      throw new Error("decode keyhort response: invalid catalog item");
  }
}

export function assertRetrieveResponse(
  value: unknown,
): asserts value is RetrieveResponse {
  if (
    !isRecord(value) ||
    !isRevision(value.state_revision, true) ||
    typeof value.secret_id !== "string" ||
    !isRevision(value.secret_revision) ||
    !isEnvelope(value.catalog) ||
    !isEnvelope(value.value)
  )
    throw new Error("decode keyhort response: invalid retrieve response");
}

export function assertSecretWriteResponse(
  value: unknown,
): asserts value is SecretWriteResponse {
  if (
    !isRecord(value) ||
    !isRevision(value.state_revision, true) ||
    typeof value.secret_id !== "string" ||
    !isRevision(value.secret_revision)
  )
    throw new Error("decode keyhort response: invalid write response");
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isEnvelope(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.nonce === "string" &&
    typeof value.ciphertext === "string"
  );
}

function isRevision(value: unknown, zero = false): value is number {
  return Number.isSafeInteger(value) && (value as number) >= (zero ? 0 : 1);
}
