import type { IncomingMessage, ServerResponse } from "node:http";
import {
  normalizeRetrieveReason,
  verifyRequest,
  verifyRetrieveRequest,
} from "@keyhort/admin-core";
import { verifyAPI } from "./handler/auth.js";
import { header, readBody, writeError } from "./handler/http.js";
import type { HandlerOptions } from "./handler/options.js";
import { SecretRoutes } from "./handler/secret-routes.js";
import { StateRoutes } from "./handler/state-routes.js";

const DEFAULT_MAX_BODY = 16 << 20;

export type { HandlerOptions } from "./handler/options.js";

export class VaultHandler {
  private readonly stateRoutes: StateRoutes;
  private readonly secretRoutes: SecretRoutes;

  constructor(private readonly options: HandlerOptions) {
    this.stateRoutes = new StateRoutes(options);
    this.secretRoutes = new SecretRoutes(options);
  }

  async serve(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    if (!this.allowBrowserRequest(request, response)) return;
    const requestURL = new URL(request.url ?? "/", "http://vault.invalid");
    const path = requestURL.pathname;
    const method = request.method ?? "GET";
    if (requestURL.search !== "" || path.includes("%"))
      return writeError(response, 404, "not found");
    if (method === "OPTIONS") {
      if (!path.startsWith("/v1/"))
        return writeError(response, 404, "not found");
      response.setHeader(
        "Access-Control-Allow-Methods",
        "GET, PUT, DELETE, OPTIONS",
      );
      response.setHeader(
        "Access-Control-Allow-Headers",
        "Content-Type, Keyhort-Actor, Keyhort-Signature, Keyhort-Master-Public-Key, Keyhort-Retrieve-Reason",
      );
      response.setHeader("Access-Control-Max-Age", "600");
      response.writeHead(204).end();
      return;
    }
    let body: Uint8Array;
    try {
      const maxBody =
        this.options.maxBody && this.options.maxBody > 0
          ? this.options.maxBody
          : DEFAULT_MAX_BODY;
      body = await readBody(request, maxBody);
    } catch {
      return writeError(response, 413, "request body too large");
    }
    const actor = header(request, "Keyhort-Actor");
    const signature = header(request, "Keyhort-Signature");

    if (path === "/v1/state" && (method === "GET" || method === "PUT")) {
      const masterPublicKey = this.options.masterKeys?.get();
      if (!masterPublicKey)
        return this.stateRoutes.handleBootstrap(
          response,
          method,
          body,
          actor,
          signature,
          request,
        );
      if (
        method === "PUT" &&
        header(request, "Keyhort-Master-Public-Key") !== ""
      )
        return writeError(response, 409, "vault is already initialized");
      if (actor !== "master") {
        const snapshot = this.options.store.get();
        if (verifyAPI(snapshot.state, actor, signature, method, path, body))
          return writeError(response, 404, "not found");
        return writeError(response, 401, "invalid identity or signature");
      }
      if (!verifyRequest(signature, actor, method, path, body, masterPublicKey))
        return writeError(response, 401, "invalid identity or signature");
      response.setHeader("Keyhort-Vault-Initialized", "true");
      if (method === "GET") return this.stateRoutes.get(response);
      return this.stateRoutes.put(response, body);
    }

    if (path === "/v1/audit" && method === "GET") {
      const masterPublicKey = this.options.masterKeys?.get();
      if (!masterPublicKey)
        return writeError(response, 503, "vault is not initialized");
      if (actor !== "master") {
        const snapshot = this.options.store.get();
        if (verifyAPI(snapshot.state, actor, signature, method, path, body))
          return writeError(response, 404, "not found");
        return writeError(response, 401, "invalid identity or signature");
      }
      if (!verifyRequest(signature, actor, method, path, body, masterPublicKey))
        return writeError(response, 401, "invalid identity or signature");
      return this.stateRoutes.audit(response);
    }

    if (path === "/v1/secrets" && method === "GET") {
      if (!this.options.masterKeys?.get())
        return writeError(response, 503, "vault is not initialized");
      if (
        this.rejectAuthenticatedMasterFromAgentRoute(
          response,
          method,
          path,
          body,
          actor,
          signature,
        )
      )
        return;
      const snapshot = this.options.store.get();
      if (!verifyAPI(snapshot.state, actor, signature, method, path, body))
        return writeError(response, 401, "invalid identity or signature");
      return this.secretRoutes.list(response, snapshot, actor);
    }

    if (path.startsWith("/v1/secrets/") && method === "GET") {
      if (!this.options.masterKeys?.get())
        return writeError(response, 503, "vault is not initialized");
      if (
        this.rejectAuthenticatedMasterFromAgentRoute(
          response,
          method,
          path,
          body,
          actor,
          signature,
          header(request, "Keyhort-Retrieve-Reason"),
        )
      )
        return;
      return this.secretRoutes.retrieve(
        response,
        request,
        path,
        body,
        actor,
        signature,
      );
    }

    if (
      path.startsWith("/v1/secrets/") &&
      (method === "PUT" || method === "DELETE")
    ) {
      if (!this.options.masterKeys?.get())
        return writeError(response, 503, "vault is not initialized");
      if (
        this.rejectAuthenticatedMasterFromAgentRoute(
          response,
          method,
          path,
          body,
          actor,
          signature,
        )
      )
        return;
      const snapshot = this.options.store.get();
      if (!verifyAPI(snapshot.state, actor, signature, method, path, body))
        return writeError(response, 401, "invalid identity or signature");
      if (method === "PUT")
        return this.secretRoutes.put(response, path, body, actor, snapshot);
      return this.secretRoutes.delete(response, path, body, actor, snapshot);
    }
    return writeError(response, 404, "not found");
  }

  private allowBrowserRequest(
    request: IncomingMessage,
    response: ServerResponse,
  ): boolean {
    const origin = header(request, "Origin");
    if (!origin) return true;
    const allowed = (this.options.allowedOrigins ?? []).some(
      (candidate) => candidate === "*" || candidate === origin,
    );
    if (!allowed) {
      writeError(response, 403, "browser origin is not allowed");
      return false;
    }
    response.setHeader("Access-Control-Allow-Origin", origin);
    response.setHeader(
      "Access-Control-Expose-Headers",
      "Keyhort-Vault-Initialized",
    );
    response.setHeader("Vary", "Origin");
    return true;
  }

  private rejectAuthenticatedMasterFromAgentRoute(
    response: ServerResponse,
    method: string,
    path: string,
    body: Uint8Array,
    actor: string,
    signature: string,
    rawReason?: string,
  ): boolean {
    if (actor !== "master") return false;
    const masterPublicKey = this.options.masterKeys?.get();
    if (!masterPublicKey) {
      writeError(response, 503, "vault is not initialized");
      return true;
    }
    let valid: boolean;
    if (rawReason === undefined) {
      valid = verifyRequest(
        signature,
        actor,
        method,
        path,
        body,
        masterPublicKey,
      );
    } else {
      let reason: string;
      try {
        reason = normalizeRetrieveReason(rawReason);
      } catch {
        writeError(response, 400, "invalid retrieve reason");
        return true;
      }
      valid = verifyRetrieveRequest(
        signature,
        actor,
        method,
        path,
        body,
        reason,
        masterPublicKey,
      );
    }
    if (!valid) {
      writeError(response, 401, "invalid identity or signature");
      return true;
    }
    writeError(response, 404, "not found");
    return true;
  }
}
