import { ed25519 } from "@noble/curves/ed25519";
import { hkdf } from "@noble/hashes/hkdf";
import { sha256 } from "@noble/hashes/sha256";
import type { APICredential } from "../types.js";
import {
  assertLength,
  base64URL,
  parseBase64URL,
  randomBytes,
  utf8,
} from "./encoding.js";

const masterPrefix = "keyhort-master1.";

export function encodeMaster(master: Uint8Array): string {
  assertLength(master, 32, "master");
  return masterPrefix + base64URL(master);
}

export function parseMaster(encoded: string): Uint8Array {
  if (!encoded.startsWith(masterPrefix)) throw new Error("invalid master key");
  const master = parseBase64URL(encoded.slice(masterPrefix.length));
  assertLength(master, 32, "master");
  return master;
}

export function deriveAPIKey(master: Uint8Array, id: string): Uint8Array {
  assertLength(master, 32, "master");
  if (!id.startsWith("api_")) throw new Error("invalid API key id");
  return derive(master, utf8(id), "keyhort/api-key/v1");
}

export function generateAPICredential(master: Uint8Array): APICredential {
  const id = `api_${base64URL(randomBytes(16))}`;
  return { id, key: deriveAPIKey(master, id) };
}

export function encodeAPICredential(credential: APICredential): string {
  assertLength(credential.key, 32, "API key");
  return `keyhort1.${credential.id}.${base64URL(credential.key)}`;
}

export function parseAPICredential(encoded: string): APICredential {
  const parts = encoded.split(".");
  if (
    parts.length !== 3 ||
    parts[0] !== "keyhort1" ||
    !parts[1].startsWith("api_")
  ) {
    throw new Error("invalid API credential format");
  }
  const key = parseBase64URL(parts[2]);
  assertLength(key, 32, "API key");
  return { id: parts[1], key };
}

export function masterSigningSeed(master: Uint8Array): Uint8Array {
  return derive(master, new Uint8Array(), "keyhort/master/sign/v1");
}

export function masterDataKey(master: Uint8Array): Uint8Array {
  return derive(master, new Uint8Array(), "keyhort/master/data/v1");
}

export function apiSigningSeed(apiKey: Uint8Array): Uint8Array {
  return derive(apiKey, new Uint8Array(), "keyhort/api/sign/v1");
}

export function apiDataKey(apiKey: Uint8Array): Uint8Array {
  return derive(apiKey, new Uint8Array(), "keyhort/api/data/v1");
}

export function publicKey(seed: Uint8Array): Uint8Array {
  assertLength(seed, 32, "signing seed");
  return ed25519.getPublicKey(seed);
}

function derive(
  secret: Uint8Array,
  salt: Uint8Array,
  info: string,
): Uint8Array {
  assertLength(secret, 32, "key material");
  return hkdf(sha256, secret, salt, utf8(info), 32);
}
