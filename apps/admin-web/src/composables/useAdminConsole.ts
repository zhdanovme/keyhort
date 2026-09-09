import { computed, onMounted, ref } from "vue";
import { api, type AuditEvent, type SessionStatus, type State } from "../api";

const vaultURLStorageKey = "keyhort.vault-urls";

export function useAdminConsole() {
  const status = ref<SessionStatus | null>(null);
  const state = ref<State | null>(null);
  const auditEvents = ref<AuditEvent[]>([]);
  const error = ref("");
  const busy = ref(false);
  const credential = ref("");
  const credentialName = ref("");
  const issuedMasterKey = ref("");
  const apiKeyName = ref("");
  const savedVaultURLs = ref(loadVaultURLs());
  const vaultURL = ref("");
  const enteredMasterKey = ref("");
  const secretID = ref("");
  const description = ref("");
  const value = ref("");
  const recipients = ref<string[]>([]);

  const canSaveSecret = computed(() => {
    return (
      /^[a-z][a-z0-9_-]{0,63}$/.test(secretID.value) &&
      description.value.trim() !== "" &&
      value.value !== ""
    );
  });

  onMounted(load);

  async function perform(action: () => Promise<void>) {
    busy.value = true;
    error.value = "";
    try {
      await action();
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : String(cause);
    } finally {
      busy.value = false;
    }
  }

  async function load() {
    await perform(async () => {
      status.value = await api.status();
      vaultURL.value = status.value.vault_url || savedVaultURLs.value[0] || "";
      if (status.value.unlocked) await refreshState();
    });
  }

  async function connectVault() {
    await perform(async () => {
      const enteredURL = vaultURL.value.trim();
      status.value = await api.connect(enteredURL);
      if (status.value.connected) {
        vaultURL.value = status.value.vault_url || enteredURL;
        rememberVaultURL(vaultURL.value);
      }
      state.value = null;
      auditEvents.value = [];
      credential.value = "";
      credentialName.value = "";
      issuedMasterKey.value = "";
      enteredMasterKey.value = "";
    });
  }

  async function changeVault() {
    status.value = await api.disconnect();
    state.value = null;
    auditEvents.value = [];
    issuedMasterKey.value = "";
    enteredMasterKey.value = "";
  }

  async function bootstrapVault() {
    await perform(async () => {
      const result = await api.bootstrap();
      status.value = result;
      issuedMasterKey.value = result.master_key;
      await refreshState();
    });
  }

  async function unlockVault() {
    await perform(async () => {
      status.value = await api.unlock(enteredMasterKey.value.trim());
      enteredMasterKey.value = "";
      await refreshState();
    });
  }

  async function refreshState() {
    const [nextState, audit] = await Promise.all([api.state(), api.audit()]);
    state.value = nextState;
    auditEvents.value = audit.events;
  }

  async function createAPIKey() {
    await perform(async () => {
      const created = await api.createAPIKey(apiKeyName.value.trim());
      credential.value = created.credential;
      credentialName.value = created.name;
      apiKeyName.value = "";
      await refreshState();
    });
  }

  async function setAPIKeyDisabled(id: string, disabled: boolean) {
    await perform(async () => {
      await api.setAPIKeyDisabled(id, disabled);
      await refreshState();
    });
  }

  function clearCredential() {
    credential.value = "";
    credentialName.value = "";
  }

  function resetSecretForm() {
    secretID.value = "";
    description.value = "";
    value.value = "";
    recipients.value = [];
  }

  async function saveSecret() {
    await perform(async () => {
      const input = {
        description: description.value.trim(),
        recipients: recipients.value,
        value: value.value,
      };
      await api.saveSecret(secretID.value, input);
      resetSecretForm();
      await refreshState();
    });
  }

  async function applyMatrixChanges(changes: {
    accessChanges: Array<{ secretId: string; recipients: string[] }>;
    deletedSecretIds: string[];
  }) {
    const deletedSecretIDs = new Set(changes.deletedSecretIds);
    await perform(async () => {
      for (const change of changes.accessChanges) {
        if (deletedSecretIDs.has(change.secretId)) continue;
        const secret = state.value?.secrets.find(
          (item) => item.id === change.secretId,
        );
        if (!secret) continue;
        await api.saveSecret(secret.id, {
          description: secret.description,
          recipients: change.recipients,
        });
      }
      for (const deletedID of changes.deletedSecretIds) {
        await api.deleteSecret(deletedID);
        if (secretID.value === deletedID) resetSecretForm();
      }
      await refreshState();
    });
  }

  function apiName(id?: string): string {
    if (!id) return "unknown";
    return state.value?.api_keys.find((item) => item.id === id)?.name ?? id;
  }

  return {
    status,
    state,
    auditEvents,
    error,
    busy,
    credential,
    credentialName,
    issuedMasterKey,
    apiKeyName,
    savedVaultURLs,
    vaultURL,
    enteredMasterKey,
    secretID,
    description,
    value,
    recipients,
    canSaveSecret,
    perform,
    connectVault,
    changeVault,
    bootstrapVault,
    unlockVault,
    refreshState,
    createAPIKey,
    setAPIKeyDisabled,
    clearCredential,
    saveSecret,
    applyMatrixChanges,
    apiName,
  };

  function rememberVaultURL(URL: string) {
    const next = [
      URL,
      ...savedVaultURLs.value.filter((savedURL) => savedURL !== URL),
    ].slice(0, 10);
    savedVaultURLs.value = next;
    try {
      window.localStorage.setItem(vaultURLStorageKey, JSON.stringify(next));
    } catch {
      // Connecting still works when browser storage is unavailable.
    }
  }
}

function loadVaultURLs(): string[] {
  try {
    const value: unknown = JSON.parse(
      window.localStorage.getItem(vaultURLStorageKey) ?? "[]",
    );
    if (!Array.isArray(value)) return [];
    const URLs = value
      .filter((item): item is string => typeof item === "string")
      .map((item) => item.trim())
      .filter(Boolean);
    return [...new Set(URLs)].slice(0, 10);
  } catch {
    return [];
  }
}
