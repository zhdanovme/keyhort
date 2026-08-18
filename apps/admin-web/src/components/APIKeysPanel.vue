<script setup lang="ts">
import type { State } from "../api";

defineProps<{
  apiKeys: State["api_keys"];
  busy: boolean;
  credential: string;
  credentialName: string;
}>();

defineEmits<{
  create: [];
  rename: [id: string];
  revoke: [id: string];
  clearCredential: [];
}>();

const apiKeyName = defineModel<string>("apiKeyName", { required: true });
const renamedAPIKeys = defineModel<Record<string, string>>("renamedAPIKeys", {
  required: true,
});
</script>

<template>
  <section class="panel">
    <div class="section-heading">
      <div>
        <p class="eyebrow">Identities</p>
        <h2>API keys</h2>
      </div>
    </div>

    <form class="secret-form" @submit.prevent="$emit('create')">
      <label>
        Short purpose name
        <input
          v-model="apiKeyName"
          data-testid="api-key-name"
          placeholder="codex-ci"
          pattern="[a-z][a-z0-9_-]{0,31}"
          autocomplete="off"
          required
        />
      </label>
      <button :disabled="busy || !/^[a-z][a-z0-9_-]{0,31}$/.test(apiKeyName)">
        Create API key
      </button>
    </form>

    <div v-if="credential" class="credential">
      <strong>{{ credentialName }} — copy once</strong>
      <code data-testid="credential">{{ credential }}</code>
      <p>
        Provision it as <code>KEYHORT_API_KEY</code>, then clear this panel.
      </p>
      <button class="quiet" @click="$emit('clearCredential')">Clear</button>
    </div>

    <ul v-if="apiKeys.length" class="rows">
      <li v-for="item in apiKeys" :key="item.id">
        <span>
          <strong>{{ item.name }}</strong>
          <small
            ><code>{{ item.id }}</code></small
          >
        </span>
        <input
          v-model="renamedAPIKeys[item.id]"
          :placeholder="item.name"
          pattern="[a-z][a-z0-9_-]{0,31}"
          aria-label="New API key name"
        />
        <button
          class="quiet"
          :disabled="
            busy ||
            !/^[a-z][a-z0-9_-]{0,31}$/.test(renamedAPIKeys[item.id] ?? '')
          "
          @click="$emit('rename', item.id)"
        >
          Rename
        </button>
        <button
          class="danger quiet"
          :disabled="busy"
          @click="$emit('revoke', item.id)"
        >
          Revoke
        </button>
      </li>
    </ul>
    <p v-else class="empty">No agent identities yet.</p>
  </section>
</template>
