import { randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  base64URL,
  normalizeRetrieveReason,
  validateSecretID,
  validateStateShape,
} from "@keyhort/admin-core";
import type {
  CatalogItem,
  RetrievalEvent,
  SecretDeleteRequest,
  SecretRecord,
  SecretWriteRequest,
} from "@keyhort/vault-api";
import { StateConflictError, type Snapshot } from "../storage.js";
import { verifyRetrieveAPI } from "./auth.js";
import { header, message, writeError, writeJSON } from "./http.js";
import type { HandlerOptions } from "./options.js";
import {
  agentOwnsPending,
  isPositiveRevision,
  parseStrictJSON,
  validateSecretWriteRequest,
} from "./validation.js";

export class SecretRoutes {
  constructor(private readonly options: HandlerOptions) {}

  put(
    response: ServerResponse,
    path: string,
    body: Uint8Array,
    actor: string,
    snapshot: Snapshot,
  ): void {
    const secretID = path.slice("/v1/secrets/".length);
    try {
      validateSecretID(secretID);
    } catch {
      return writeError(response, 404, "not found");
    }
    let input: SecretWriteRequest;
    try {
      input = parseStrictJSON(body, ["revision", "catalog", "value"]);
      validateSecretWriteRequest(input);
    } catch {
      return writeError(response, 400, "invalid encrypted secret");
    }
    const nextRecord: SecretRecord = {
      secret_id: secretID,
      revision: input.revision,
      owner_api_key_id: actor,
      master: null,
      recipients: [
        { api_key_id: actor, catalog: input.catalog, value: input.value },
      ],
    };
    const state = structuredClone(snapshot.state);
    const index = state.secrets.findIndex(
      (secret) => secret.secret_id === secretID,
    );
    if (index < 0) {
      if (input.revision !== 1)
        return writeError(response, 409, "secret revision conflict");
      state.secrets.push(nextRecord);
    } else {
      const current = state.secrets[index];
      if (JSON.stringify(current) === JSON.stringify(nextRecord)) {
        return writeJSON(response, 200, {
          state_revision: snapshot.state.revision,
          secret_id: secretID,
          secret_revision: input.revision,
        });
      }
      if (!agentOwnsPending(current, actor))
        return writeError(
          response,
          409,
          "secret is not an agent-owned pending secret",
        );
      if (input.revision !== current.revision + 1)
        return writeError(response, 409, "secret revision conflict");
      state.secrets[index] = nextRecord;
    }
    state.secrets.sort((left, right) =>
      left.secret_id.localeCompare(right.secret_id),
    );
    state.revision++;
    try {
      validateStateShape(state);
      this.options.store.replace(state, JSON.stringify(state));
    } catch (cause) {
      if (cause instanceof StateConflictError)
        return writeError(response, 409, "state revision conflict");
      if (cause instanceof Error && cause.message.includes("state"))
        return writeError(response, 500, "state persistence failed");
      return writeError(response, 400, "invalid encrypted secret");
    }
    return writeJSON(response, 200, {
      state_revision: state.revision,
      secret_id: secretID,
      secret_revision: input.revision,
    });
  }

  delete(
    response: ServerResponse,
    path: string,
    body: Uint8Array,
    actor: string,
    snapshot: Snapshot,
  ): void {
    const secretID = path.slice("/v1/secrets/".length);
    try {
      validateSecretID(secretID);
    } catch {
      return writeError(response, 404, "not found");
    }
    let input: SecretDeleteRequest;
    try {
      input = parseStrictJSON(body, ["revision"]);
      if (!isPositiveRevision(input.revision)) throw new Error();
    } catch {
      return writeError(response, 400, "invalid delete request");
    }
    const state = structuredClone(snapshot.state);
    const index = state.secrets.findIndex(
      (secret) => secret.secret_id === secretID,
    );
    if (index < 0) return writeError(response, 404, "not found");
    const current = state.secrets[index];
    if (!agentOwnsPending(current, actor))
      return writeError(response, 404, "not found");
    if (input.revision !== current.revision)
      return writeError(response, 409, "secret revision conflict");
    state.secrets.splice(index, 1);
    state.revision++;
    try {
      this.options.store.replace(state, JSON.stringify(state));
    } catch (cause) {
      if (cause instanceof StateConflictError)
        return writeError(response, 409, "state revision conflict");
      return writeError(response, 500, "state persistence failed");
    }
    return writeJSON(response, 200, {
      state_revision: state.revision,
      secret_id: secretID,
      secret_revision: current.revision,
    });
  }

  list(response: ServerResponse, snapshot: Snapshot, actor: string): void {
    const items: CatalogItem[] = [];
    for (const secret of snapshot.state.secrets) {
      const recipient = secret.recipients.find(
        (item) => item.api_key_id === actor,
      );
      if (recipient) {
        items.push({
          secret_id: secret.secret_id,
          secret_revision: secret.revision,
          nonce: recipient.catalog.nonce,
          ciphertext: recipient.catalog.ciphertext,
        });
      }
    }
    items.sort((left, right) => left.secret_id.localeCompare(right.secret_id));
    return writeJSON(response, 200, {
      state_revision: snapshot.state.revision,
      items,
    });
  }

  retrieve(
    response: ServerResponse,
    request: IncomingMessage,
    path: string,
    body: Uint8Array,
    actor: string,
    signature: string,
  ): void {
    const secretID = path.slice("/v1/secrets/".length);
    const snapshot = this.options.store.get();
    const rawReason = header(request, "Keyhort-Retrieve-Reason");
    let reason: string;
    let reasonError = false;
    try {
      reason = normalizeRetrieveReason(rawReason);
    } catch {
      reason = rawReason.trim();
      reasonError = true;
    }
    const verified = verifyRetrieveAPI(
      snapshot.state,
      actor,
      signature,
      request.method ?? "GET",
      path,
      body,
      reason,
    );
    const event: RetrievalEvent = {
      timestamp: (this.options.now?.() ?? new Date()).toISOString(),
      request_id: `req_${base64URL(randomBytes(12))}`,
      actor_id: actor,
      actor_name: verified.actorName,
      actor_trusted: verified.trusted,
      secret_id: secretID,
      reason: reasonError ? "<invalid>" : reason,
      state_revision: snapshot.state.revision,
      result: "not_found",
    };
    if (reasonError) {
      event.result = "invalid_reason";
      this.auditBestEffort(event);
      return writeError(response, 400, "invalid retrieve reason");
    }
    if (!verified.trusted) {
      event.result = "invalid_signature";
      this.auditBestEffort(event);
      return writeError(response, 401, "invalid identity or signature");
    }
    try {
      validateSecretID(secretID);
    } catch {
      this.auditBestEffort(event);
      return writeError(response, 404, "not found");
    }
    const secret = snapshot.state.secrets.find(
      (item) => item.secret_id === secretID,
    );
    if (secret) {
      event.secret_revision = secret.revision;
      const recipient = secret.recipients.find(
        (item) => item.api_key_id === actor,
      );
      if (recipient) {
        event.result = "allowed";
        try {
          if (!this.options.audit) throw new Error();
          this.options.audit.append(event);
        } catch {
          return writeError(response, 503, "retrieval audit unavailable");
        }
        return writeJSON(response, 200, {
          state_revision: snapshot.state.revision,
          secret_id: secret.secret_id,
          secret_revision: secret.revision,
          catalog: recipient.catalog,
          value: recipient.value,
        });
      }
      event.result = "denied";
    }
    this.auditBestEffort(event);
    return writeError(response, 404, "not found");
  }

  private auditBestEffort(event: RetrievalEvent): void {
    try {
      this.options.audit?.append(event);
    } catch (cause) {
      console.error("retrieval audit failed", event.result, message(cause));
    }
  }
}
