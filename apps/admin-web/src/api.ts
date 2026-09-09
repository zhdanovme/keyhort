import {
  AdminSession,
  type RetrievalEvent,
  type SecretInput,
  type SecretView,
  type SessionStatus,
  type StateView,
} from "@keyhort/admin-core";

export type Secret = SecretView;
export type State = StateView;
export type AuditEvent = RetrievalEvent;
export type { SecretInput, SessionStatus };

const session = new AdminSession();

export const api = {
  status: async (): Promise<SessionStatus> => session.status(),
  disconnect: async (): Promise<SessionStatus> => session.disconnect(),
  connect: (vaultURL: string) => session.connect(vaultURL),
  bootstrap: () => session.bootstrap(),
  unlock: (masterKey: string) => session.unlock(masterKey),
  state: () => session.view(),
  audit: () => session.audit(),
  createAPIKey: async (name: string) => ({
    name,
    credential: await session.createAPIKey(name),
  }),
  renameAPIKey: async (id: string, name: string) => {
    await session.renameAPIKey(id, name);
    return { ok: true };
  },
  setAPIKeyDisabled: async (id: string, disabled: boolean) => {
    await session.setAPIKeyDisabled(id, disabled);
    return { ok: true };
  },
  revokeAPIKey: async (id: string) => {
    await session.revokeAPIKey(id);
    return { ok: true };
  },
  saveSecret: async (id: string, input: SecretInput) => {
    await session.upsertSecret(id, input);
    return { ok: true };
  },
  deleteSecret: async (id: string) => {
    await session.deleteSecret(id);
    return { ok: true };
  },
};
