import { verifyRequest, verifyRetrieveRequest } from "@keyhort/admin-core";
import type { State } from "@keyhort/vault-api";
import { parsePublicKey } from "../storage.js";

export function verifyAPI(
  state: State,
  actor: string,
  signature: string,
  method: string,
  path: string,
  body: Uint8Array,
): boolean {
  const apiKey = state.api_keys.find((item) => item.api_key_id === actor);
  if (!apiKey || apiKey.disabled === true) return false;
  try {
    return verifyRequest(
      signature,
      actor,
      method,
      path,
      body,
      parsePublicKey(apiKey.signing_public_key),
    );
  } catch {
    return false;
  }
}

export function verifyRetrieveAPI(
  state: State,
  actor: string,
  signature: string,
  method: string,
  path: string,
  body: Uint8Array,
  reason: string,
): { trusted: boolean; actorName: string } {
  const apiKey = state.api_keys.find((item) => item.api_key_id === actor);
  if (!apiKey) return { trusted: false, actorName: actor };
  if (apiKey.disabled === true) {
    return {
      trusted: false,
      actorName: apiKey.name ?? apiKey.api_key_id,
    };
  }
  let trusted = false;
  try {
    trusted = verifyRetrieveRequest(
      signature,
      actor,
      method,
      path,
      body,
      reason,
      parsePublicKey(apiKey.signing_public_key),
    );
  } catch {}
  return { trusted, actorName: apiKey.name ?? apiKey.api_key_id };
}
