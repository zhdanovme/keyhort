import { describe, expect, it } from "vitest";
import {
  encodeAPICredential,
  generateAPICredential,
  randomBytes,
} from "@keyhort/admin-core";
import {
  CREDENTIAL_VARIABLE,
  KeyhortClient,
  URL_VARIABLE,
  validateEnvironmentName,
} from "./index.js";

describe("agent HTTP client", () => {
  it("validates Vault origins, credentials, and environment names", () => {
    const credential = encodeAPICredential(
      generateAPICredential(randomBytes(32)),
    );
    expect(
      () => new KeyhortClient("https://vault.example/path", credential),
    ).toThrow(URL_VARIABLE);
    expect(() => new KeyhortClient("https://vault.example", "invalid")).toThrow(
      CREDENTIAL_VARIABLE,
    );
    expect(() => validateEnvironmentName("GITHUB_TOKEN")).not.toThrow();
    expect(() => validateEnvironmentName(CREDENTIAL_VARIABLE)).toThrow(
      "reserved",
    );
  });

  it("rejects malformed successful responses", async () => {
    const credential = encodeAPICredential(
      generateAPICredential(randomBytes(32)),
    );
    const fetcher = async () =>
      new Response(
        JSON.stringify({ state_revision: 0, items: [{ broken: true }] }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    const client = new KeyhortClient(
      "https://vault.example",
      credential,
      fetcher as typeof fetch,
    );
    await expect(client.list()).rejects.toThrow("invalid catalog item");
  });
});
