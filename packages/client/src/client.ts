import {
  decryptCatalog,
  decryptValue,
  encryptPendingSecret,
  normalizeRetrieveReason,
  parseAPICredential,
  validateSecretID,
  type APICredential,
} from "@keyhort/admin-core";
import type {
  CatalogResponse,
  RetrieveResponse,
  SecretWriteResponse,
} from "@keyhort/vault-api";
import { CREDENTIAL_VARIABLE, URL_VARIABLE, validateURL } from "./config.js";
import { request } from "./request.js";
import {
  assertCatalogResponse,
  assertRetrieveResponse,
  assertSecretWriteResponse,
} from "./response.js";
import type { Catalog, Key, Retriever, SaveResult, Saver } from "./types.js";

export class KeyhortClient implements Catalog, Retriever, Saver {
  readonly baseURL: string;
  private readonly credential: APICredential;

  constructor(
    rawURL: string,
    rawCredential: string,
    private readonly fetcher: typeof fetch = globalThis.fetch,
  ) {
    this.baseURL = validateURL(rawURL);
    try {
      this.credential = parseAPICredential(rawCredential);
    } catch (cause) {
      throw new Error(`invalid ${CREDENTIAL_VARIABLE}: ${message(cause)}`);
    }
  }

  static fromEnvironment(
    environment: NodeJS.ProcessEnv = process.env,
    fetcher: typeof fetch = globalThis.fetch,
  ): KeyhortClient {
    return new KeyhortClient(
      environment[URL_VARIABLE] ?? "",
      environment[CREDENTIAL_VARIABLE] ?? "",
      fetcher,
    );
  }

  async list(signal?: AbortSignal): Promise<Key[]> {
    const catalog = await this.catalog(signal);
    return catalog.items.map((item) => {
      try {
        const payload = decryptCatalog(
          this.credential,
          item.secret_id,
          item.secret_revision,
          { nonce: item.nonce, ciphertext: item.ciphertext },
        );
        return { id: payload.secret_id, description: payload.description };
      } catch (cause) {
        throw new Error(
          `decrypt catalog item ${JSON.stringify(item.secret_id)}: ${message(cause)}`,
        );
      }
    });
  }

  async retrieve(
    secretID: string,
    reason: string,
    signal?: AbortSignal,
  ): Promise<string> {
    validateSecretID(secretID);
    reason = normalizeRetrieveReason(reason);
    const response = await this.request<RetrieveResponse>(
      "GET",
      `/v1/secrets/${secretID}`,
      undefined,
      reason,
      signal,
    );
    assertRetrieveResponse(response);
    if (response.secret_id !== secretID)
      throw new Error("retrieve response identity mismatch");
    try {
      decryptCatalog(
        this.credential,
        response.secret_id,
        response.secret_revision,
        response.catalog,
      );
      return decryptValue(
        this.credential,
        response.secret_id,
        response.secret_revision,
        response.value,
      ).value;
    } catch (cause) {
      throw new Error(`decrypt retrieve value: ${message(cause)}`);
    }
  }

  async save(
    secretID: string,
    description: string,
    value: string,
    signal?: AbortSignal,
  ): Promise<SaveResult> {
    validateSecretID(secretID);
    const catalog = await this.catalog(signal);
    const current = catalog.items.find((item) => item.secret_id === secretID);
    const revision = current ? current.secret_revision + 1 : 1;
    const record = encryptPendingSecret(
      this.credential,
      secretID,
      revision,
      description,
      value,
    );
    const recipient = record.recipients[0];
    const body = JSON.stringify({
      revision,
      catalog: recipient.catalog,
      value: recipient.value,
    });
    const response = await this.request<SecretWriteResponse>(
      "PUT",
      `/v1/secrets/${secretID}`,
      body,
      undefined,
      signal,
    );
    assertSecretWriteResponse(response);
    if (
      response.secret_id !== secretID ||
      response.secret_revision !== revision
    ) {
      throw new Error("save response identity mismatch");
    }
    return { id: secretID, revision, saved: true };
  }

  private async catalog(signal?: AbortSignal): Promise<CatalogResponse> {
    const response = await this.request<CatalogResponse>(
      "GET",
      "/v1/secrets",
      undefined,
      undefined,
      signal,
    );
    assertCatalogResponse(response);
    return response;
  }

  private request<T>(
    method: string,
    path: string,
    encodedBody?: string,
    reason?: string,
    callerSignal?: AbortSignal,
  ): Promise<T> {
    return request<T>({
      baseURL: this.baseURL,
      credential: this.credential,
      fetcher: this.fetcher,
      method,
      path,
      ...(encodedBody === undefined ? {} : { encodedBody }),
      ...(reason === undefined ? {} : { reason }),
      ...(callerSignal === undefined ? {} : { callerSignal }),
    });
  }
}

function message(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}
