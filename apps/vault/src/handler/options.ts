import type { AuditLog, MasterKeyStore, StateStore } from "../storage.js";

export interface HandlerOptions {
  masterKeys?: MasterKeyStore;
  store: StateStore;
  audit?: AuditLog;
  maxBody?: number;
  now?: () => Date;
  allowedOrigins?: string[];
}
