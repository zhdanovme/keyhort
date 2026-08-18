import type { IncomingMessage, ServerResponse } from "node:http";
import { verifyRequest } from "@keyhort/admin-core";
import type { RevisionResponse, State } from "@keyhort/vault-api";
import {
  AlreadyInitializedError,
  StateConflictError,
  parsePublicKey,
} from "../storage.js";
import { header, message, writeError, writeJSON } from "./http.js";
import type { HandlerOptions } from "./options.js";
import { decodeState, isEmptyState } from "./validation.js";

const AUDIT_LIMIT = 200;

export class StateRoutes {
  constructor(private readonly options: HandlerOptions) {}

  handleBootstrap(
    response: ServerResponse,
    method: string,
    body: Uint8Array,
    actor: string,
    signature: string,
    request: IncomingMessage,
  ): void {
    if (method === "GET") {
      if (body.length !== 0)
        return writeError(response, 400, "bootstrap probe body must be empty");
      response.setHeader("Keyhort-Vault-Initialized", "false");
      return this.get(response);
    }
    if (!this.options.masterKeys)
      return writeError(response, 503, "vault bootstrap storage unavailable");
    let masterPublicKey: Uint8Array;
    try {
      masterPublicKey = parsePublicKey(
        header(request, "Keyhort-Master-Public-Key"),
      );
    } catch {
      return writeError(response, 401, "invalid bootstrap proof");
    }
    if (
      actor !== "master" ||
      !verifyRequest(
        signature,
        actor,
        method,
        "/v1/state",
        body,
        masterPublicKey,
      )
    )
      return writeError(response, 401, "invalid bootstrap proof");
    let next: State;
    try {
      next = decodeState(body);
      if (!isEmptyState(next)) throw new Error();
    } catch {
      return writeError(
        response,
        400,
        "bootstrap requires empty revision zero state",
      );
    }
    if (!isEmptyState(this.options.store.get().state))
      return writeError(
        response,
        409,
        "non-empty state cannot be bootstrapped",
      );
    try {
      this.options.masterKeys.initialize(masterPublicKey);
    } catch (cause) {
      if (cause instanceof AlreadyInitializedError)
        return writeError(response, 409, "vault is already initialized");
      return writeError(response, 500, "vault bootstrap persistence failed");
    }
    response.setHeader("Keyhort-Vault-Initialized", "true");
    return writeJSON(response, 200, { revision: 0 } satisfies RevisionResponse);
  }

  get(response: ServerResponse): void {
    const snapshot = this.options.store.get();
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(snapshot.body);
  }

  put(response: ServerResponse, body: Uint8Array): void {
    let next: State;
    try {
      next = decodeState(body);
    } catch (cause) {
      return writeError(response, 400, message(cause));
    }
    try {
      this.options.store.replace(next, new TextDecoder().decode(body));
    } catch (cause) {
      if (cause instanceof StateConflictError)
        return writeError(response, 409, "state revision conflict");
      return writeError(response, 500, "state persistence failed");
    }
    return writeJSON(response, 200, { revision: next.revision });
  }

  audit(response: ServerResponse): void {
    try {
      if (!this.options.audit) throw new Error();
      return writeJSON(response, 200, {
        events: this.options.audit.recent(AUDIT_LIMIT),
      });
    } catch {
      return writeError(response, 503, "retrieval audit unavailable");
    }
  }
}
