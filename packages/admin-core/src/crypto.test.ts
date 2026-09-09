import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { SecretRecord } from "@keyhort/vault-api";
import {
  apiSigningSeed,
  base64URL,
  canonicalJSON,
  decryptPendingSecret,
  decryptMaster,
  deriveAPIKey,
  encodeAPICredential,
  encryptPendingSecret,
  masterSigningSeed,
  normalizeRetrieveReason,
  parseAPICredential,
  parseBase64URL,
  parseMaster,
  publicKey,
  signRequest,
  signRetrieveRequest,
  utf8,
  verifyRequest,
  verifyRetrieveRequest,
} from "./crypto.js";
import type { MasterPayload } from "./types.js";

interface Vector {
  api_credential: string;
  api_key: string;
  api_key_id: string;
  api_public_key: string;
  api_sign_seed: string;
  master: string;
  master_envelope: { nonce: string; ciphertext: string };
  master_payload: MasterPayload;
  master_payload_canonical: string;
  master_public_key: string;
  master_sign_seed: string;
  signature: string;
  signature_body: string;
}

const vector = JSON.parse(
  readFileSync(
    fileURLToPath(new URL("../../testvectors/admin-v1.json", import.meta.url)),
    "utf8",
  ),
) as Vector;

describe("Keyhort protocol cryptography", () => {
  it("derives signing and API identities byte-for-byte", () => {
    const master = parseMaster(vector.master);
    const apiKey = deriveAPIKey(master, vector.api_key_id);
    expect(base64URL(apiKey)).toBe(vector.api_key);
    expect(encodeAPICredential({ id: vector.api_key_id, key: apiKey })).toBe(
      vector.api_credential,
    );
    expect(base64URL(masterSigningSeed(master))).toBe(vector.master_sign_seed);
    expect(base64URL(publicKey(masterSigningSeed(master)))).toBe(
      vector.master_public_key,
    );
    expect(base64URL(apiSigningSeed(apiKey))).toBe(vector.api_sign_seed);
    expect(base64URL(publicKey(apiSigningSeed(apiKey)))).toBe(
      vector.api_public_key,
    );
  });

  it("matches canonical JSON and request signatures", () => {
    expect(canonicalJSON(vector.master_payload)).toBe(
      vector.master_payload_canonical,
    );
    expect(
      signRequest(
        "master",
        "PUT",
        "/v1/state",
        utf8(vector.signature_body),
        masterSigningSeed(parseMaster(vector.master)),
      ),
    ).toBe(vector.signature);
  });

  it("decrypts a deterministic XChaCha20-Poly1305 protocol envelope", () => {
    const record: SecretRecord = {
      secret_id: vector.master_payload.secret_id,
      revision: vector.master_payload.revision,
      master: vector.master_envelope,
      recipients: [],
    };
    expect(decryptMaster(parseMaster(vector.master), record)).toEqual(
      vector.master_payload,
    );
  });

  it("rejects non-canonical base64url", () => {
    expect(() => parseBase64URL("not+url")).toThrow("base64url");
  });

  it("round-trips agent credentials and pending envelopes", () => {
    const master = parseMaster(vector.master);
    const credential = parseAPICredential(vector.api_credential);
    expect(encodeAPICredential(credential)).toBe(vector.api_credential);
    const pending = encryptPendingSecret(
      credential,
      "stripe",
      1,
      "Stripe token",
      "secret-value",
    );
    expect(decryptPendingSecret(master, pending)).toEqual({
      secret_id: "stripe",
      revision: 1,
      description: "Stripe token",
      value: "secret-value",
      recipients: [vector.api_key_id],
    });
  });

  it("verifies normal and reason-bound request signatures", () => {
    const body = utf8("{}");
    const seed = apiSigningSeed(parseAPICredential(vector.api_credential).key);
    const publicSigningKey = publicKey(seed);
    const signature = signRequest("master", "PUT", "/v1/state", body, seed);
    expect(
      verifyRequest(
        signature,
        "master",
        "PUT",
        "/v1/state",
        body,
        publicSigningKey,
      ),
    ).toBe(true);
    const retrieve = signRetrieveRequest(
      vector.api_key_id,
      "GET",
      "/v1/secrets/github",
      new Uint8Array(),
      "run tests",
      seed,
    );
    expect(
      verifyRetrieveRequest(
        retrieve,
        vector.api_key_id,
        "GET",
        "/v1/secrets/github",
        new Uint8Array(),
        "run tests",
        publicSigningKey,
      ),
    ).toBe(true);
    expect(
      verifyRetrieveRequest(
        retrieve,
        vector.api_key_id,
        "GET",
        "/v1/secrets/github",
        new Uint8Array(),
        "different reason",
        publicSigningKey,
      ),
    ).toBe(false);
    expect(normalizeRetrieveReason("  production deploy  ")).toBe(
      "production deploy",
    );
    expect(() => normalizeRetrieveReason("bad\nreason")).toThrow("control");
    expect(normalizeRetrieveReason("я".repeat(140))).toHaveLength(140);
    expect(() => normalizeRetrieveReason("a".repeat(141))).toThrow(
      "1-140 characters",
    );
  });
});
