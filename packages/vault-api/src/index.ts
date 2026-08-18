export type { components, operations, paths } from "./schema.js";

import type { components } from "./schema.js";

export type State = components["schemas"]["State"];
export type Envelope = components["schemas"]["Envelope"];
export type APIKeyRecord = components["schemas"]["APIKeyRecord"];
export type RecipientRecord = components["schemas"]["RecipientRecord"];
export type SecretRecord = components["schemas"]["SecretRecord"];
export type RevisionResponse = components["schemas"]["RevisionResponse"];
export type RetrievalEvent = components["schemas"]["RetrievalEvent"];
export type AuditResponse = components["schemas"]["AuditResponse"];
export type CatalogItem = components["schemas"]["CatalogItem"];
export type CatalogResponse = components["schemas"]["CatalogResponse"];
export type RetrieveResponse = components["schemas"]["RetrieveResponse"];
export type SecretWriteRequest = components["schemas"]["SecretWriteRequest"];
export type SecretDeleteRequest = components["schemas"]["SecretDeleteRequest"];
export type SecretWriteResponse = components["schemas"]["SecretWriteResponse"];

export interface VaultResponse<T> {
  body: T;
  headers: Headers;
}

export class VaultHTTPError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(`Vault returned ${status}: ${message}`);
  }
}

export class VaultHTTPClient {
  readonly baseURL: string;
  private readonly fetcher: typeof fetch;

  constructor(rawURL: string, fetcher: typeof fetch = globalThis.fetch) {
    this.fetcher = fetcher.bind(globalThis);
    const parsed = new URL(rawURL);
    if (
      (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
      parsed.username !== "" ||
      parsed.password !== "" ||
      parsed.search !== "" ||
      parsed.hash !== "" ||
      (parsed.pathname !== "" && parsed.pathname !== "/")
    ) {
      throw new Error("Vault URL must be an HTTP(S) origin");
    }
    this.baseURL = parsed.origin;
  }

  request<T>(path: string, init: RequestInit = {}): Promise<VaultResponse<T>> {
    return this.doRequest<T>(path, init);
  }

  private async doRequest<T>(
    path: string,
    init: RequestInit,
  ): Promise<VaultResponse<T>> {
    const response = await this.fetcher(`${this.baseURL}${path}`, init);
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message =
        typeof body === "object" &&
        body !== null &&
        "error" in body &&
        typeof body.error === "string"
          ? body.error
          : response.statusText || "request failed";
      throw new VaultHTTPError(response.status, message);
    }
    return { body: body as T, headers: response.headers };
  }
}
