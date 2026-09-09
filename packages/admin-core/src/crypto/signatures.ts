import { ed25519 } from "@noble/curves/ed25519";
import { sha256 } from "@noble/hashes/sha256";
import {
  assertLength,
  base64URL,
  bytesToHex,
  parseBase64URL,
  utf8,
} from "./encoding.js";
import { validProtocolPath } from "./validation.js";

export function signatureMessage(
  actor: string,
  method: string,
  path: string,
  body: Uint8Array,
): Uint8Array {
  if (!validProtocolPath(path) || path.includes("?")) {
    throw new Error("non-canonical protocol path");
  }
  const digest = bytesToHex(sha256(body));
  return utf8(
    `KEYHORT1\n${actor}\n${method.toUpperCase()}\n${path}\n${digest}\n`,
  );
}

export function signRequest(
  actor: string,
  method: string,
  path: string,
  body: Uint8Array,
  seed: Uint8Array,
): string {
  return base64URL(
    ed25519.sign(signatureMessage(actor, method, path, body), seed),
  );
}

export function verifyRequest(
  signature: string,
  actor: string,
  method: string,
  path: string,
  body: Uint8Array,
  signingPublicKey: Uint8Array,
): boolean {
  try {
    assertLength(signingPublicKey, 32, "public key");
    return ed25519.verify(
      parseBase64URL(signature),
      signatureMessage(actor, method, path, body),
      signingPublicKey,
    );
  } catch {
    return false;
  }
}

export function retrieveSignatureMessage(
  actor: string,
  method: string,
  path: string,
  body: Uint8Array,
  reason: string,
): Uint8Array {
  if (!validProtocolPath(path) || path.includes("?")) {
    throw new Error("non-canonical protocol path");
  }
  const bodyDigest = bytesToHex(sha256(body));
  const reasonDigest = bytesToHex(sha256(utf8(reason)));
  return utf8(
    `KEYHORT-RETRIEVE1\n${actor}\n${method.toUpperCase()}\n${path}\n${bodyDigest}\n${reasonDigest}\n`,
  );
}

export function signRetrieveRequest(
  actor: string,
  method: string,
  path: string,
  body: Uint8Array,
  reason: string,
  seed: Uint8Array,
): string {
  return base64URL(
    ed25519.sign(
      retrieveSignatureMessage(actor, method, path, body, reason),
      seed,
    ),
  );
}

export function verifyRetrieveRequest(
  signature: string,
  actor: string,
  method: string,
  path: string,
  body: Uint8Array,
  reason: string,
  signingPublicKey: Uint8Array,
): boolean {
  try {
    assertLength(signingPublicKey, 32, "public key");
    return ed25519.verify(
      parseBase64URL(signature),
      retrieveSignatureMessage(actor, method, path, body, reason),
      signingPublicKey,
    );
  } catch {
    return false;
  }
}

export function normalizeRetrieveReason(reason: string): string {
  reason = reason.trim();
  if (reason === "" || Array.from(reason).length > 140) {
    throw new Error("retrieve reason must be 1-140 characters");
  }
  if (/\p{Cc}/u.test(reason)) {
    throw new Error("retrieve reason contains a control character");
  }
  return reason;
}
