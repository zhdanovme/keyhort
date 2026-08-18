import {
  apiSigningSeed,
  signRequest,
  signRetrieveRequest,
  utf8,
  type APICredential,
} from "@keyhort/admin-core";
import { isRecord } from "./response.js";

const REQUEST_TIMEOUT_MS = 15_000;
const MAX_RESPONSE_BODY = 16 << 20;

interface RequestOptions {
  baseURL: string;
  credential: APICredential;
  fetcher: typeof fetch;
  method: string;
  path: string;
  encodedBody?: string;
  reason?: string;
  callerSignal?: AbortSignal;
}

export async function request<T>(options: RequestOptions): Promise<T> {
  const body =
    options.encodedBody === undefined
      ? new Uint8Array()
      : utf8(options.encodedBody);
  const seed = apiSigningSeed(options.credential.key);
  const signature = options.reason
    ? signRetrieveRequest(
        options.credential.id,
        options.method,
        options.path,
        body,
        options.reason,
        seed,
      )
    : signRequest(
        options.credential.id,
        options.method,
        options.path,
        body,
        seed,
      );
  const headers: Record<string, string> = {
    "Keyhort-Actor": options.credential.id,
    "Keyhort-Signature": signature,
  };
  if (options.reason) headers["Keyhort-Retrieve-Reason"] = options.reason;
  if (options.encodedBody !== undefined)
    headers["Content-Type"] = "application/json";
  const timeoutSignal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const signal = options.callerSignal
    ? AbortSignal.any([options.callerSignal, timeoutSignal])
    : timeoutSignal;
  let response: Response;
  try {
    response = await options.fetcher(`${options.baseURL}${options.path}`, {
      method: options.method,
      headers,
      body: options.encodedBody,
      signal,
    });
  } catch (cause) {
    throw new Error(`keyhort request: ${message(cause)}`);
  }
  const responseBody = await readLimitedResponse(response, MAX_RESPONSE_BODY);
  let parsed: unknown = {};
  try {
    parsed = JSON.parse(responseBody);
  } catch {
    if (response.ok) throw new Error("decode keyhort response: invalid JSON");
  }
  if (!response.ok) {
    const error =
      isRecord(parsed) && typeof parsed.error === "string"
        ? parsed.error
        : response.statusText || "request failed";
    throw new Error(`vault returned ${response.status}: ${error}`);
  }
  return parsed as T;
}

async function readLimitedResponse(
  response: Response,
  limit: number,
): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw new Error("read keyhort response: response body too large");
    }
    chunks.push(value);
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.length;
  }
  return new TextDecoder().decode(body);
}

function message(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}
