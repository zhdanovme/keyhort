import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect } from "vitest";
import {
  AdminSession,
  apiSigningSeed,
  parseAPICredential,
  signRequest,
  signRetrieveRequest,
  utf8,
} from "@keyhort/admin-core";
import { rethrowCleanupFailure } from "../helpers/cleanup.js";
import { assertNoSensitivePattern } from "../helpers/sensitive.js";
import { VaultProcess } from "../helpers/vault-process.js";

export class VaultSystemFixture {
  private readonly directories: string[] = [];
  private readonly vaults: VaultProcess[] = [];

  async cleanup(): Promise<void> {
    const results = await Promise.allSettled(
      this.vaults.splice(0).map((vault) => vault.stop()),
    );
    for (const directory of this.directories.splice(0))
      rmSync(directory, { recursive: true, force: true });
    rethrowCleanupFailure(results);
  }

  temporaryDirectory(): string {
    const directory = mkdtempSync(join(tmpdir(), "keyhort-system-test-"));
    this.directories.push(directory);
    return directory;
  }

  async startVault(directory: string): Promise<VaultProcess> {
    const vault = await VaultProcess.start(directory);
    this.vaults.push(vault);
    return vault;
  }

  async initialized(url: string) {
    const admin = new AdminSession();
    await admin.connect(url);
    const bootstrap = await admin.bootstrap();
    const credential = await admin.createAPIKey("system-agent");
    return { admin, credential, masterKey: bootstrap.master_key };
  }
}

export async function signedRequest(
  baseURL: string,
  input: {
    actor: string;
    seed: Uint8Array;
    method: string;
    path: string;
    requestPath?: string;
    body?: string;
    reason?: string;
    signatureReason?: string;
  },
): Promise<Response> {
  const body = input.body ?? "";
  const signatureReason = input.signatureReason ?? input.reason;
  const signature =
    signatureReason === undefined
      ? signRequest(
          input.actor,
          input.method,
          input.path,
          utf8(body),
          input.seed,
        )
      : signRetrieveRequest(
          input.actor,
          input.method,
          input.path,
          utf8(body),
          signatureReason,
          input.seed,
        );
  const headers = new Headers({
    "Keyhort-Actor": input.actor,
    "Keyhort-Signature": signature,
  });
  if (input.reason !== undefined)
    headers.set("Keyhort-Retrieve-Reason", input.reason);
  if (input.body !== undefined) headers.set("Content-Type", "application/json");
  return fetch(`${baseURL}${input.requestPath ?? input.path}`, {
    method: input.method,
    headers,
    body: input.body,
  });
}

export function deletePending(
  baseURL: string,
  credential: ReturnType<typeof parseAPICredential>,
  secretID: string,
  revision: number,
): Promise<Response> {
  return signedRequest(baseURL, {
    actor: credential.id,
    seed: apiSigningSeed(credential.key),
    method: "DELETE",
    path: `/v1/secrets/${secretID}`,
    body: JSON.stringify({ revision }),
  });
}

export async function expectError(
  response: Response,
  status: number,
): Promise<void> {
  expect(response.status).toBe(status);
  expect(response.headers.get("Content-Type")).toMatch(/^application\/json/);
  const body = (await response.json()) as Record<string, unknown>;
  expect(Object.keys(body)).toEqual(["error"]);
  expect(typeof body.error).toBe("string");
  assertNoSensitivePattern(
    JSON.stringify(body),
    /canary|Keyhort-Signature|invalid-signature-canary/,
    "error response reflected sensitive request material",
  );
}

export function requireCapturedRequest(request: Request | undefined): Request {
  if (!request) throw new Error("state PUT was not captured");
  return request;
}
