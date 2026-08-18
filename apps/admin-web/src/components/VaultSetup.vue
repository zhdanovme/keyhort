<script setup lang="ts">
import type { SessionStatus } from "../api";

defineProps<{
  status: SessionStatus;
  busy: boolean;
  savedVaultURLs: string[];
}>();

defineEmits<{
  connect: [];
  bootstrap: [];
  unlock: [];
  change: [];
}>();

const vaultURL = defineModel<string>("vaultURL", { required: true });
const masterKey = defineModel<string>("masterKey", { required: true });
</script>

<template>
  <section v-if="!status.connected" class="setup panel connection">
    <p class="eyebrow">Step 1</p>
    <h2>Where is your Vault?</h2>
    <p>Enter the Keyhort Vault origin. HTTP and HTTPS are both supported.</p>
    <form @submit.prevent="$emit('connect')">
      <label>
        Vault URL
        <input
          v-model="vaultURL"
          data-testid="vault-url"
          placeholder="http://vault.internal:8080"
          autocomplete="url"
        />
      </label>
      <button :disabled="busy || !vaultURL.trim()">Connect to Vault</button>
    </form>
    <div v-if="savedVaultURLs.length" class="saved-vaults">
      <p>Saved Vaults</p>
      <ul data-testid="saved-vault-urls">
        <li v-for="(savedURL, index) in savedVaultURLs" :key="savedURL">
          <button
            type="button"
            class="saved-vault"
            @click="vaultURL = savedURL"
          >
            <code>{{ savedURL }}</code>
            <span v-if="index === 0">latest</span>
          </button>
        </li>
      </ul>
    </div>
  </section>

  <section v-else-if="!status.vault_initialized" class="setup panel">
    <p class="eyebrow">Empty Vault</p>
    <h2>This Vault is not initialized</h2>
    <p>
      I will generate the only master key locally, install only its public key
      in the Vault, and show the master key to you once.
    </p>
    <div class="actions">
      <button :disabled="busy" @click="$emit('bootstrap')">
        Initialize Vault
      </button>
      <button class="secondary" @click="$emit('change')">Change Vault</button>
    </div>
  </section>

  <section v-else class="setup panel">
    <p class="eyebrow">Vault found</p>
    <h2>Unlock with the master key</h2>
    <p>
      The Vault already has a public identity. Its matching master key stays
      only in this local session and is never sent to the Vault.
    </p>
    <form @submit.prevent="$emit('unlock')">
      <label>
        Master key
        <input
          v-model="masterKey"
          data-testid="master-input"
          type="password"
          placeholder="keyhort-master1.…"
          autocomplete="off"
        />
      </label>
      <div class="actions">
        <button :disabled="busy || !masterKey.trim()">Unlock Vault</button>
        <button type="button" class="secondary" @click="$emit('change')">
          Change Vault
        </button>
      </div>
    </form>
  </section>
</template>
