<script setup lang="ts">
import APIKeysPanel from "./components/APIKeysPanel.vue";
import AuditPanel from "./components/AuditPanel.vue";
import MasterKeyPanel from "./components/MasterKeyPanel.vue";
import SecretsPanel from "./components/SecretsPanel.vue";
import VaultSetup from "./components/VaultSetup.vue";
import { useAdminConsole } from "./composables/useAdminConsole";

const {
  status,
  state,
  auditEvents,
  error,
  busy,
  credential,
  credentialName,
  issuedMasterKey,
  apiKeyName,
  renamedAPIKeys,
  savedVaultURLs,
  vaultURL,
  enteredMasterKey,
  secretID,
  description,
  value,
  recipients,
  editing,
  canSaveSecret,
  perform,
  connectVault,
  changeVault,
  bootstrapVault,
  unlockVault,
  refreshState,
  createAPIKey,
  renameAPIKey,
  revokeAPIKey,
  clearCredential,
  editSecret,
  resetSecretForm,
  saveSecret,
  deleteSecret,
  apiName,
} = useAdminConsole();
</script>

<template>
  <main>
    <header>
      <div class="brand-mark">K</div>
      <div>
        <p class="eyebrow">Browser master console</p>
        <h1>Keyhort</h1>
      </div>
      <span class="local-badge">Direct to Vault</span>
    </header>

    <div v-if="error" class="alert" role="alert">{{ error }}</div>

    <VaultSetup
      v-if="status && !status.unlocked"
      v-model:vaultURL="vaultURL"
      v-model:masterKey="enteredMasterKey"
      :status="status"
      :busy="busy"
      :saved-vault-u-r-ls="savedVaultURLs"
      @connect="connectVault"
      @bootstrap="bootstrapVault"
      @unlock="unlockVault"
      @change="changeVault"
    />

    <template v-else-if="status?.unlocked">
      <MasterKeyPanel
        v-if="issuedMasterKey"
        :master-key="issuedMasterKey"
        @hide="issuedMasterKey = ''"
      />

      <section class="bootstrap panel">
        <div>
          <p class="eyebrow">Vault unlocked</p>
          <code>{{ status.vault_url }}</code>
        </div>
      </section>

      <div class="toolbar">
        <span v-if="state">Vault revision {{ state.revision }}</span>
        <div class="actions">
          <button
            class="secondary"
            :disabled="busy"
            @click="perform(refreshState)"
          >
            Refresh admin view
          </button>
          <button class="secondary" @click="changeVault">Change Vault</button>
        </div>
      </div>

      <div v-if="state" class="grid">
        <APIKeysPanel
          v-model:apiKeyName="apiKeyName"
          v-model:renamedAPIKeys="renamedAPIKeys"
          :api-keys="state.api_keys"
          :busy="busy"
          :credential="credential"
          :credential-name="credentialName"
          @create="createAPIKey"
          @rename="renameAPIKey"
          @revoke="revokeAPIKey"
          @clear-credential="clearCredential"
        />

        <SecretsPanel
          v-model:secretID="secretID"
          v-model:description="description"
          v-model:value="value"
          v-model:recipients="recipients"
          v-model:editing="editing"
          :secrets="state.secrets"
          :api-keys="state.api_keys"
          :busy="busy"
          :can-save="canSaveSecret"
          :api-name="apiName"
          @edit="editSecret"
          @delete="deleteSecret"
          @save="saveSecret"
          @reset="resetSecretForm"
        />

        <AuditPanel :events="auditEvents" />
      </div>
    </template>

    <div v-else class="loading">Loading admin console…</div>
  </main>
</template>
