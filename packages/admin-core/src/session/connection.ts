import {
  VaultHTTPClient,
  VaultHTTPError,
  type AuditResponse,
  type RevisionResponse,
  type State,
} from "@keyhort/vault-api";
import {
  base64URL,
  masterSigningSeed,
  publicKey,
  signRequest,
  utf8,
} from "../crypto.js";
import { validateAuditResponse, validateStateShape } from "../validation.js";

const emptyBody = new Uint8Array();

export class AdminVaultConnection {
  private vault?: VaultHTTPClient;
  initialized = false;

  constructor(private readonly fetcher: typeof fetch) {}

  get connected(): boolean {
    return this.vault !== undefined;
  }

  get baseURL(): string | undefined {
    return this.vault?.baseURL;
  }

  reset(): void {
    this.vault = undefined;
    this.initialized = false;
  }

  async connect(vaultURL: string): Promise<void> {
    this.reset();
    const candidate = new VaultHTTPClient(vaultURL, this.fetcher);
    let initialized: boolean;
    try {
      const response = await candidate.request<State>("/v1/state");
      initialized =
        response.headers.get("Keyhort-Vault-Initialized") !== "false";
      if (initialized)
        throw new Error("Vault returned an ambiguous bootstrap response");
      validateStateShape(response.body);
      if (response.body.revision !== 0)
        throw new Error("empty Vault has a non-zero revision");
    } catch (cause) {
      if (cause instanceof VaultHTTPError && cause.status === 401)
        initialized = true;
      else throw cause;
    }
    this.vault = candidate;
    this.initialized = initialized;
  }

  async bootstrap(master: Uint8Array): Promise<void> {
    if (this.initialized) throw new Error("Vault is already initialized");
    const seed = masterSigningSeed(master);
    const state = emptyState();
    const encodedBody = JSON.stringify(state);
    const response = await this.requireVault().request<RevisionResponse>(
      "/v1/state",
      {
        method: "PUT",
        headers: this.signedHeaders("PUT", "/v1/state", encodedBody, seed, {
          "Keyhort-Master-Public-Key": base64URL(publicKey(seed)),
          "Content-Type": "application/json",
        }),
        body: encodedBody,
      },
    );
    validateRevisionResponse(response.body);
    if (response.body.revision !== 0)
      throw new Error("Vault confirmed wrong bootstrap revision");
    this.initialized = true;
  }

  async getState(master: Uint8Array): Promise<State> {
    const path = "/v1/state";
    const response = await this.requireVault().request<State>(path, {
      headers: this.signedHeaders(
        "GET",
        path,
        undefined,
        masterSigningSeed(master),
      ),
    });
    return response.body;
  }

  async putState(master: Uint8Array, state: State): Promise<void> {
    const path = "/v1/state";
    const body = JSON.stringify(state);
    const response = await this.requireVault().request<RevisionResponse>(path, {
      method: "PUT",
      headers: this.signedHeaders(
        "PUT",
        path,
        body,
        masterSigningSeed(master),
        { "Content-Type": "application/json" },
      ),
      body,
    });
    validateRevisionResponse(response.body);
    if (response.body.revision !== state.revision) {
      throw new Error("Vault confirmed wrong state revision");
    }
  }

  async audit(master: Uint8Array): Promise<AuditResponse> {
    const path = "/v1/audit";
    const response = await this.requireVault().request<AuditResponse>(path, {
      headers: this.signedHeaders(
        "GET",
        path,
        undefined,
        masterSigningSeed(master),
      ),
    });
    validateAuditResponse(response.body);
    return response.body;
  }

  private signedHeaders(
    method: string,
    path: string,
    body: string | undefined,
    seed: Uint8Array,
    additional: Record<string, string> = {},
  ): Headers {
    const headers = new Headers(additional);
    headers.set("Keyhort-Actor", "master");
    headers.set(
      "Keyhort-Signature",
      signRequest(
        "master",
        method,
        path,
        body === undefined ? emptyBody : utf8(body),
        seed,
      ),
    );
    return headers;
  }

  private requireVault(): VaultHTTPClient {
    if (!this.vault) throw new Error("connect to a Vault first");
    return this.vault;
  }
}

function emptyState(): State {
  return { format: "keyhort-state-v1", revision: 0, api_keys: [], secrets: [] };
}

function validateRevisionResponse(value: RevisionResponse): void {
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => key !== "revision") ||
    !Number.isSafeInteger(value.revision) ||
    value.revision < 0
  ) {
    throw new Error("Vault returned an invalid revision response");
  }
}
