<script setup lang="ts">
import type { Secret, State } from "../api";

defineProps<{
  secrets: State["secrets"];
  apiKeys: State["api_keys"];
  busy: boolean;
  canSave: boolean;
  apiName: (id?: string) => string;
}>();

defineEmits<{
  edit: [secret: Secret];
  delete: [id: string];
  save: [];
  reset: [];
}>();

const secretID = defineModel<string>("secretID", { required: true });
const description = defineModel<string>("description", { required: true });
const value = defineModel<string>("value", { required: true });
const recipients = defineModel<string[]>("recipients", { required: true });
const editing = defineModel<boolean>("editing", { required: true });
</script>

<template>
  <section class="panel">
    <div class="section-heading">
      <div>
        <p class="eyebrow">Encrypted grants</p>
        <h2>Keys</h2>
      </div>
    </div>

    <ul v-if="secrets.length" class="secret-list">
      <li v-for="secret in secrets" :key="secret.id">
        <button class="secret-main" @click="$emit('edit', secret)">
          <code>{{ secret.id }}</code>
          <span>{{ secret.description }}</span>
          <small v-if="secret.pending">
            Pending from {{ apiName(secret.owner_api_key_id) }}
          </small>
          <small v-else>{{ secret.recipients.length }} recipient(s)</small>
        </button>
        <button
          class="danger quiet"
          :disabled="busy"
          @click="$emit('delete', secret.id)"
        >
          Delete
        </button>
      </li>
    </ul>
    <p v-else class="empty">No encrypted keys yet.</p>

    <form class="secret-form" @submit.prevent="$emit('save')">
      <h3>{{ editing ? `Edit ${secretID}` : "Add key" }}</h3>
      <label>
        String ID
        <input
          v-model="secretID"
          :disabled="editing"
          placeholder="github"
          autocomplete="off"
        />
      </label>
      <label>
        Description
        <textarea v-model="description" placeholder="Repository token for CI" />
      </label>
      <label>
        Value {{ editing ? "(leave blank to keep current)" : "" }}
        <input v-model="value" type="password" autocomplete="new-password" />
      </label>
      <fieldset>
        <legend>Recipients</legend>
        <label v-for="item in apiKeys" :key="item.id" class="check">
          <input v-model="recipients" type="checkbox" :value="item.id" />
          <strong>{{ item.name }}</strong>
          <small
            ><code>{{ item.id }}</code></small
          >
        </label>
        <span v-if="!apiKeys.length" class="empty">
          Create an API key first.
        </span>
      </fieldset>
      <div class="actions">
        <button type="submit" :disabled="busy || !canSave">
          Save encrypted key
        </button>
        <button
          v-if="editing"
          type="button"
          class="secondary"
          @click="$emit('reset')"
        >
          Cancel
        </button>
      </div>
    </form>
  </section>
</template>
