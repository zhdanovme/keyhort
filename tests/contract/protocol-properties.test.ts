import { hkdfSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  apiSigningSeed,
  base64URL,
  decryptCatalog,
  decryptMaster,
  decryptValue,
  deriveAPIKey,
  encryptSecret,
  masterSigningSeed,
  publicKey,
  signRequest,
  utf8,
  validateFullState,
  verifyRequest,
} from "@keyhort/admin-core";
import type { MasterPayload, State } from "@keyhort/admin-core";

describe("generated protocol properties", () => {
  it("matches Node's independent RFC 5869 HKDF implementation", () => {
    const master = Uint8Array.from({ length: 32 }, (_, index) => index);
    const expected = Buffer.from(
      hkdfSync(
        "sha256",
        master,
        Buffer.alloc(0),
        Buffer.from("keyhort/master/sign/v1"),
        32,
      ),
    );
    expect(Buffer.from(masterSigningSeed(master))).toEqual(expected);
  });

  it("round-trips a deterministic generated state corpus and rejects every envelope mutation", () => {
    const random = xorshift32(0x4b455948);
    for (let index = 0; index < 32; index++) {
      const master = bytes(random, 32);
      const identities = [
        credential(master, bytes(random, 16)),
        credential(master, bytes(random, 16)),
      ];
      const payload: MasterPayload = {
        secret_id: `secret_${index}`,
        revision: index + 1,
        description: `generated € 😀 line\n${index}`,
        value: index % 2 === 0 ? "" : `value\u0000-as-text-${index}`,
        recipients: [identities[1].id, identities[0].id, identities[1].id],
      };
      const record = encryptSecret(master, payload);
      expect(decryptMaster(master, record)).toEqual({
        ...payload,
        recipients: identities.map((identity) => identity.id).sort(),
      });
      for (const identity of identities) {
        const recipient = record.recipients.find(
          (item) => item.api_key_id === identity.id,
        );
        if (!recipient) throw new Error("generated recipient is missing");
        expect(
          decryptCatalog(
            identity,
            record.secret_id,
            record.revision,
            recipient.catalog,
          ),
        ).toMatchObject({
          secret_id: payload.secret_id,
          revision: payload.revision,
          description: payload.description,
        });
        expect(
          decryptValue(
            identity,
            record.secret_id,
            record.revision,
            recipient.value,
          ).value,
        ).toBe(payload.value);
      }

      const state: State = {
        format: "keyhort-state-v1",
        revision: index + 1,
        api_keys: identities.map((identity, identityIndex) => ({
          api_key_id: identity.id,
          name: `generated-${identityIndex}`,
          signing_public_key: base64URL(
            publicKey(apiSigningSeed(identity.key)),
          ),
        })),
        secrets: [record],
      };
      expect(validateFullState(master, state).get(payload.secret_id)).toEqual({
        ...payload,
        recipients: identities.map((identity) => identity.id).sort(),
      });

      for (const mutate of [
        (copy: typeof record) => {
          if (!copy.master) throw new Error("missing master envelope");
          copy.master.ciphertext = flip(copy.master.ciphertext);
        },
        (copy: typeof record) => {
          if (!copy.master) throw new Error("missing master envelope");
          copy.master.nonce = flip(copy.master.nonce);
        },
        (copy: typeof record) => {
          copy.secret_id = `${copy.secret_id}_changed`;
        },
        (copy: typeof record) => {
          copy.revision++;
        },
      ]) {
        const tampered = structuredClone(record);
        mutate(tampered);
        expect(() => decryptMaster(master, tampered)).toThrow();
      }
      const recipient = record.recipients[0];
      const tamperedCatalog = structuredClone(recipient.catalog);
      tamperedCatalog.ciphertext = flip(tamperedCatalog.ciphertext);
      expect(() =>
        decryptCatalog(
          identities.find((identity) => identity.id === recipient.api_key_id)!,
          record.secret_id,
          record.revision,
          tamperedCatalog,
        ),
      ).toThrow();
      const tamperedValue = structuredClone(recipient.value);
      tamperedValue.ciphertext = flip(tamperedValue.ciphertext);
      expect(() =>
        decryptValue(
          identities.find((identity) => identity.id === recipient.api_key_id)!,
          record.secret_id,
          record.revision,
          tamperedValue,
        ),
      ).toThrow();
    }
  });

  it("binds signatures to every actor, method, path, and body field", () => {
    const seed = Uint8Array.from({ length: 32 }, (_, index) => 255 - index);
    const signingPublicKey = publicKey(seed);
    const body = utf8('{"revision":1}');
    const signature = signRequest(
      "api_generated",
      "PUT",
      "/v1/secrets/generated",
      body,
      seed,
    );
    expect(
      verifyRequest(
        signature,
        "api_generated",
        "PUT",
        "/v1/secrets/generated",
        body,
        signingPublicKey,
      ),
    ).toBe(true);
    for (const mutation of [
      ["api_other", "PUT", "/v1/secrets/generated", body] as const,
      ["api_generated", "GET", "/v1/secrets/generated", body] as const,
      ["api_generated", "PUT", "/v1/secrets/other", body] as const,
      ["api_generated", "PUT", "/v1/secrets/generated", utf8("{}")] as const,
    ]) {
      const [actor, method, path, mutatedBody] = mutation;
      expect(
        verifyRequest(
          signature,
          actor,
          method,
          path,
          mutatedBody,
          signingPublicKey,
        ),
      ).toBe(false);
    }
  });
});

function credential(master: Uint8Array, idBytes: Uint8Array) {
  const id = `api_${base64URL(idBytes)}`;
  return { id, key: deriveAPIKey(master, id) };
}

function bytes(random: () => number, length: number): Uint8Array {
  return Uint8Array.from({ length }, () => random() & 0xff);
}

function xorshift32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return state >>> 0;
  };
}

function flip(value: string): string {
  if (value.length === 0) throw new Error("cannot flip empty base64url");
  return `${value[0] === "A" ? "B" : "A"}${value.slice(1)}`;
}
