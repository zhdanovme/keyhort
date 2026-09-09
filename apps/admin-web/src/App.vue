<script setup lang="ts">
import { ref } from "vue";
import AccessMatrixPanel from "./components/AccessMatrixPanel.vue";
import AuditPanel from "./components/AuditPanel.vue";
import MasterKeyPanel from "./components/MasterKeyPanel.vue";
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
} = useAdminConsole();

type AdminPage = "matrix" | "audit";
const activePage = ref<AdminPage>("matrix");

function selectPage(page: AdminPage) {
  activePage.value = page;
}
</script>

<template>
  <main>
    <header>
      <div class="brand-mark">K</div>
      <div>
        <p class="eyebrow">Browser master console</p>
        <h1>Keyhort</h1>
      </div>
      <div v-if="status?.unlocked" class="header-session">
        <span class="vault-status">
          <strong>Vault unlocked</strong>
          <code>{{ status.vault_url }}</code>
        </span>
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

      <nav class="admin-nav" aria-label="Admin pages">
        <button
          class="admin-tab"
          :class="{ active: activePage === 'matrix' }"
          :aria-current="activePage === 'matrix' ? 'page' : undefined"
          @click="selectPage('matrix')"
        >
          Access matrix
        </button>
        <button
          class="admin-tab"
          :class="{ active: activePage === 'audit' }"
          :aria-current="activePage === 'audit' ? 'page' : undefined"
          @click="selectPage('audit')"
        >
          Audit
        </button>
      </nav>

      <div v-if="state" class="admin-workspace">
        <div v-show="activePage === 'matrix'" class="matrix-stack">
          <AccessMatrixPanel
            v-model:apiKeyName="apiKeyName"
            v-model:secretID="secretID"
            v-model:description="description"
            v-model:value="value"
            v-model:recipients="recipients"
            :secrets="state.secrets"
            :api-keys="state.api_keys"
            :busy="busy"
            :credential="credential"
            :credential-name="credentialName"
            :can-save-secret="canSaveSecret"
            :api-name="apiName"
            @apply="applyMatrixChanges"
            @create-api-key="createAPIKey"
            @clear-credential="clearCredential"
            @save-secret="saveSecret"
            @toggle-api-key="setAPIKeyDisabled"
          />
        </div>

        <AuditPanel v-if="activePage === 'audit'" :events="auditEvents" />
      </div>
    </template>

    <div v-else class="loading">Loading admin console…</div>

    <footer>
      <a
        href="https://github.com/zhdanovme/keyhort"
        target="_blank"
        rel="noreferrer"
      >
        GitHub
      </a>
    </footer>
  </main>
</template>
