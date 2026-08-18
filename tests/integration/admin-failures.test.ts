import { createServer } from "node:net";
import { createServer as createHTTPServer } from "node:http";
import { once } from "node:events";
import { chmodSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { AdminSession } from "@keyhort/admin-core";
import { rethrowCleanupFailure } from "../helpers/cleanup.js";
import { assertNoSensitivePattern } from "../helpers/sensitive.js";
import { VaultProcess } from "../helpers/vault-process.js";

const directories: string[] = [];
const vaults: VaultProcess[] = [];

afterEach(async () => {
  const results = await Promise.allSettled(
    vaults.splice(0).map((vault) => vault.stop()),
  );
  for (const directory of directories.splice(0)) {
    chmodSync(directory, 0o700);
    rmSync(directory, { recursive: true, force: true });
  }
  rethrowCleanupFailure(results);
});

describe("admin failure integration", () => {
  it("[ADM-07] remains disconnected for invalid and unavailable Vault URLs", async () => {
    const invalid = new AdminSession();
    await expect(invalid.connect("not a Vault URL")).rejects.toThrow();
    expect(invalid.status()).toMatchObject({
      connected: false,
      unlocked: false,
    });

    const unavailableURL = await closedLocalOrigin();
    const unavailable = new AdminSession();
    await expect(unavailable.connect(unavailableURL)).rejects.toThrow();
    expect(unavailable.status()).toMatchObject({
      connected: false,
      unlocked: false,
    });
  }, 5_000);

  it("[ADM-07] remains disconnected for a malformed Vault response", async () => {
    const malformedServer = createHTTPServer((_request, response) => {
      response.writeHead(200, {
        "Content-Type": "application/json",
        Connection: "close",
      });
      response.end("{}");
    });
    malformedServer.listen(0, "127.0.0.1");
    await once(malformedServer, "listening");
    const malformedAddress = malformedServer.address();
    if (!malformedAddress || typeof malformedAddress === "string")
      throw new Error("missing malformed server address");
    const malformed = new AdminSession();
    await expect(
      malformed.connect(`http://127.0.0.1:${malformedAddress.port}`),
    ).rejects.toThrow();
    expect(malformed.status().connected).toBe(false);
    const malformedClosed = once(malformedServer, "close");
    malformedServer.close();
    await malformedClosed;
  }, 5_000);

  it("[ADM-07] recovers from a denied browser origin without restarting Vault", async () => {
    const { vault } = await freshVault();
    let origin = "https://attacker.test";
    const browserFetch: typeof fetch = (input, init) => {
      const headers = new Headers(init?.headers);
      headers.set("Origin", origin);
      return fetch(input, { ...init, headers });
    };
    const browserAdmin = new AdminSession(browserFetch);
    await expect(browserAdmin.connect(vault.url)).rejects.toThrow("403");
    expect(browserAdmin.status().connected).toBe(false);
    origin = "https://admin.test";
    await expect(browserAdmin.connect(vault.url)).resolves.toMatchObject({
      connected: true,
      vault_initialized: false,
    });
  }, 5_000);

  it("[ID-03] never returns an API credential on persistence failure or lost response", async () => {
    const { admin, directory, vault } = await freshVault();
    const { master_key: masterKey } = await admin.bootstrap();
    const beforeFailure = await admin.view();

    chmodSync(directory, 0o500);
    const persistenceError = await captureError(
      admin.createAPIKey("persistence-failure"),
    );
    chmodSync(directory, 0o700);
    expect(persistenceError.message).toContain("500");
    assertNoSensitivePattern(
      persistenceError.message,
      /keyhort1\./,
      "persistence error exposed an API credential",
    );
    await expect(admin.view()).resolves.toEqual(beforeFailure);

    let dropNextStateResponse = false;
    const lossyFetch: typeof fetch = async (input, init) => {
      const request = new Request(input, init);
      const response = await fetch(request);
      if (
        dropNextStateResponse &&
        request.method === "PUT" &&
        new URL(request.url).pathname === "/v1/state"
      ) {
        dropNextStateResponse = false;
        await response.arrayBuffer();
        throw new Error("simulated lost committed response");
      }
      return response;
    };
    const lossyAdmin = new AdminSession(lossyFetch);
    await lossyAdmin.connect(vault.url);
    await lossyAdmin.unlock(masterKey);
    await lossyAdmin.view();
    dropNextStateResponse = true;
    const lostResponse = await captureError(
      lossyAdmin.createAPIKey("lost-response-agent"),
    );
    expect(lostResponse.message).toContain("simulated lost committed response");
    assertNoSensitivePattern(
      lostResponse.message,
      /keyhort1\./,
      "lost-response error exposed an API credential",
    );

    const verifier = new AdminSession();
    await verifier.connect(vault.url);
    await verifier.unlock(masterKey);
    const committed = await verifier.view();
    expect(committed.revision).toBe(beforeFailure.revision + 1);
    expect(committed.api_keys.map((item) => item.name)).toEqual([
      "lost-response-agent",
    ]);
    await expect(
      lossyAdmin.createAPIKey("lost-response-agent"),
    ).rejects.toThrow("Vault state changed");
    expect((await verifier.view()).api_keys).toHaveLength(1);
  });
});

async function freshVault() {
  const directory = mkdtempSync(join(tmpdir(), "keyhort-admin-failure-test-"));
  directories.push(directory);
  const vault = await VaultProcess.start(directory);
  vaults.push(vault);
  const admin = new AdminSession();
  await admin.connect(vault.url);
  return { admin, directory, vault };
}

async function closedLocalOrigin(): Promise<string> {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("missing local address");
  const origin = `http://127.0.0.1:${address.port}`;
  const closed = once(server, "close");
  server.close();
  await closed;
  return origin;
}

async function captureError(promise: Promise<unknown>): Promise<Error> {
  try {
    await promise;
  } catch (cause) {
    return cause instanceof Error ? cause : new Error(String(cause));
  }
  throw new Error("operation unexpectedly succeeded");
}
