<script setup lang="ts">
import {
  computed,
  nextTick,
  onMounted,
  onUnmounted,
  onUpdated,
  reactive,
  ref,
  watch,
} from "vue";
import type { State } from "../api";

const props = defineProps<{
  secrets: State["secrets"];
  apiKeys: State["api_keys"];
  busy: boolean;
  credential: string;
  credentialName: string;
  canSaveSecret: boolean;
  apiName: (id?: string) => string;
}>();

const emit = defineEmits<{
  apply: [
    changes: {
      accessChanges: Array<{ secretId: string; recipients: string[] }>;
      deletedSecretIds: string[];
    },
  ];
  createApiKey: [];
  clearCredential: [];
  saveSecret: [];
  toggleApiKey: [id: string, disabled: boolean];
}>();

const apiKeyName = defineModel<string>("apiKeyName", { required: true });
const secretID = defineModel<string>("secretID", { required: true });
const description = defineModel<string>("description", { required: true });
const value = defineModel<string>("value", { required: true });
const recipients = defineModel<string[]>("recipients", { required: true });

const stagedRecipients = reactive<Record<string, string[]>>({});
const deletedSecretIds = reactive(new Set<string>());
const copyState = ref<"idle" | "copied" | "error">("idle");
const isCreatingAPIKey = ref(false);
const apiKeyNameInput = ref<HTMLInputElement | null>(null);
const matrixTable = ref<HTMLTableElement | null>(null);
const matrixHeader = ref<HTMLTableSectionElement | null>(null);
let matrixResizeObserver: ResizeObserver | undefined;

// Horizontal overflow prevents CSS sticky from following the page scroll.
// Move the actual header so its controls and column widths stay synchronized.
function updateStickyHeader() {
  const table = matrixTable.value;
  const header = matrixHeader.value;
  if (!table || !header) return;
  const bounds = table.getBoundingClientRect();
  const offset = Math.min(
    Math.max(0, -bounds.top),
    Math.max(0, bounds.height - header.offsetHeight),
  );
  header.style.transform = `translateY(${offset}px)`;
}

onMounted(() => {
  window.addEventListener("scroll", updateStickyHeader, { passive: true });
  window.addEventListener("resize", updateStickyHeader);
  if (typeof ResizeObserver !== "undefined") {
    matrixResizeObserver = new ResizeObserver(updateStickyHeader);
    if (matrixTable.value) matrixResizeObserver.observe(matrixTable.value);
  }
  updateStickyHeader();
});
onUpdated(updateStickyHeader);
onUnmounted(() => {
  window.removeEventListener("scroll", updateStickyHeader);
  window.removeEventListener("resize", updateStickyHeader);
  matrixResizeObserver?.disconnect();
});

watch(
  () => props.credential,
  (credential) => {
    copyState.value = "idle";
    if (credential) isCreatingAPIKey.value = false;
  },
);

async function startAPIKeyCreation() {
  isCreatingAPIKey.value = true;
  await nextTick();
  apiKeyNameInput.value?.focus();
}

function cancelAPIKeyCreation() {
  apiKeyName.value = "";
  isCreatingAPIKey.value = false;
}

async function copyCredential() {
  try {
    await navigator.clipboard.writeText(props.credential);
    copyState.value = "copied";
  } catch {
    copyState.value = "error";
  }
}

function resetChanges() {
  for (const key of Object.keys(stagedRecipients)) delete stagedRecipients[key];
  for (const secret of props.secrets) {
    stagedRecipients[secret.id] = [...secret.recipients];
  }
  deletedSecretIds.clear();
}

watch(() => props.secrets, resetChanges, { immediate: true });

function toggleAccess(secretId: string, apiKeyId: string, enabled: boolean) {
  const current = new Set(stagedRecipients[secretId] ?? []);
  if (enabled) current.add(apiKeyId);
  else current.delete(apiKeyId);
  stagedRecipients[secretId] = [...current];
}

function toggleDeletion(secretId: string) {
  if (deletedSecretIds.has(secretId)) deletedSecretIds.delete(secretId);
  else deletedSecretIds.add(secretId);
}

function isGranted(secretId: string, apiKeyId: string) {
  return (stagedRecipients[secretId] ?? []).includes(apiKeyId);
}

const accessUpdates = computed(() =>
  props.secrets
    .filter(
      (secret) =>
        !deletedSecretIds.has(secret.id) &&
        [...secret.recipients].sort().join("\0") !==
          [...(stagedRecipients[secret.id] ?? [])].sort().join("\0"),
    )
    .map((secret) => ({
      secretId: secret.id,
      recipients: [...(stagedRecipients[secret.id] ?? [])],
    })),
);

const accessChanges = computed(() =>
  props.secrets.flatMap((secret) => {
    if (deletedSecretIds.has(secret.id)) return [];
    const original = new Set(secret.recipients);
    const staged = new Set(stagedRecipients[secret.id] ?? []);
    return props.apiKeys
      .filter((apiKey) => original.has(apiKey.id) !== staged.has(apiKey.id))
      .map((apiKey) => ({
        key: `${secret.id}:${apiKey.id}`,
        secretId: secret.id,
        apiKeyName: apiKey.name,
        action: staged.has(apiKey.id) ? "Grant" : "Revoke",
      }));
  }),
);

const totalChanges = computed(
  () => accessChanges.value.length + deletedSecretIds.size,
);

function applyChanges() {
  if (!totalChanges.value) return;
  emit("apply", {
    accessChanges: accessUpdates.value,
    deletedSecretIds: [...deletedSecretIds],
  });
}
</script>

<template>
  <section class="access-panel" aria-label="Access matrix">
    <div v-if="credential" class="matrix-credential" role="status">
      <div>
        <strong>{{ credentialName }} added</strong>
        <p>The new API identity is now a matrix column.</p>
      </div>
      <span
        data-testid="credential"
        class="credential-value"
        aria-hidden="true"
      >
        {{ credential }}
      </span>
      <div class="actions">
        <button @click="copyCredential">
          {{ copyState === "copied" ? "Copied" : "Copy credential" }}
        </button>
        <button class="quiet" @click="$emit('clearCredential')">Clear</button>
      </div>
      <small v-if="copyState === 'error'" class="copy-error" role="alert">
        Copy failed. Check clipboard access and try again.
      </small>
    </div>

    <div class="access-matrix" role="grid" aria-label="Secret access matrix">
      <div class="matrix-scroll">
        <table ref="matrixTable">
          <thead ref="matrixHeader">
            <tr>
              <th scope="col">Secret</th>
              <th
                v-for="apiKey in apiKeys"
                :key="apiKey.id"
                scope="col"
                :class="{ 'is-disabled-identity': apiKey.disabled }"
              >
                <span class="matrix-identity-heading">
                  <span>{{ apiKey.name }}</span>
                  <small v-if="apiKey.disabled">Disabled</small>
                  <button
                    type="button"
                    class="quiet identity-toggle"
                    :disabled="busy"
                    :aria-label="`${apiKey.disabled ? 'Enable' : 'Disable'} ${apiKey.name}`"
                    @click="$emit('toggleApiKey', apiKey.id, !apiKey.disabled)"
                  >
                    {{ apiKey.disabled ? "Enable" : "Disable" }}
                  </button>
                </span>
              </th>
              <th
                scope="col"
                class="matrix-create-column"
                :class="{ 'is-creating': isCreatingAPIKey }"
              >
                <button
                  v-if="!isCreatingAPIKey"
                  type="button"
                  class="quiet matrix-add-column"
                  aria-label="New key"
                  :aria-expanded="false"
                  @click="startAPIKeyCreation"
                >
                  <span aria-hidden="true">+</span>
                  New key
                </button>
                <form
                  v-else
                  class="matrix-api-create"
                  @submit.prevent="$emit('createApiKey')"
                >
                  <input
                    ref="apiKeyNameInput"
                    v-model="apiKeyName"
                    data-testid="api-key-name"
                    aria-label="API identity name"
                    placeholder="Identity name"
                    pattern="[a-z][a-z0-9_-]{0,31}"
                    autocomplete="off"
                    required
                  />
                  <span class="matrix-api-create-actions">
                    <button
                      :disabled="
                        busy || !/^[a-z][a-z0-9_-]{0,31}$/.test(apiKeyName)
                      "
                    >
                      Create identity
                    </button>
                    <button
                      type="button"
                      class="quiet"
                      :disabled="busy"
                      @click="cancelAPIKeyCreation"
                    >
                      Cancel
                    </button>
                  </span>
                </form>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="secret in secrets"
              :key="secret.id"
              class="matrix-secret-row"
              :class="{ 'is-delete-staged': deletedSecretIds.has(secret.id) }"
            >
              <th scope="row">
                <div class="secret-cell">
                  <span class="secret-copy">
                    <code>{{ secret.id }}</code>
                    <span>{{ secret.description }}</span>
                    <small v-if="secret.pending">
                      Pending from {{ apiName(secret.owner_api_key_id) }}
                    </small>
                  </span>
                  <button
                    type="button"
                    class="quiet matrix-delete"
                    :class="{ danger: !deletedSecretIds.has(secret.id) }"
                    :disabled="busy"
                    :aria-label="`${deletedSecretIds.has(secret.id) ? 'Keep' : 'Delete'} ${secret.id}`"
                    @click="toggleDeletion(secret.id)"
                  >
                    <svg
                      v-if="!deletedSecretIds.has(secret.id)"
                      viewBox="0 0 24 24"
                      aria-hidden="true"
                    >
                      <path
                        d="M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13M10 11v5m4-5v5"
                      />
                    </svg>
                    <svg v-else viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M9 7H5v-4M5 7a8 8 0 1 1-1 8" />
                    </svg>
                  </button>
                </div>
              </th>
              <td
                v-for="apiKey in apiKeys"
                :key="apiKey.id"
                :class="{ 'is-disabled-identity': apiKey.disabled }"
              >
                <input
                  type="checkbox"
                  :disabled="busy || deletedSecretIds.has(secret.id)"
                  :checked="isGranted(secret.id, apiKey.id)"
                  :aria-label="`${secret.id} access for ${apiKey.id}`"
                  :title="`${secret.id} access for ${apiKey.name}`"
                  @change="
                    toggleAccess(
                      secret.id,
                      apiKey.id,
                      ($event.target as HTMLInputElement).checked,
                    )
                  "
                />
              </td>
              <td class="matrix-create-column" aria-hidden="true"></td>
            </tr>
            <tr class="secret-create-row">
              <th scope="row">
                <form
                  id="matrix-secret-create"
                  class="matrix-secret-create"
                  @submit.prevent="$emit('saveSecret')"
                >
                  <strong>Add secret</strong>
                  <input
                    v-model="secretID"
                    aria-label="String ID"
                    placeholder="Secret ID"
                    autocomplete="off"
                  />
                  <textarea
                    v-model="description"
                    aria-label="Description"
                    placeholder="Description"
                  />
                  <input
                    v-model="value"
                    type="password"
                    aria-label="Value"
                    placeholder="Value"
                    autocomplete="new-password"
                  />
                  <button type="submit" :disabled="busy || !canSaveSecret">
                    Save secret
                  </button>
                </form>
              </th>
              <td
                v-for="apiKey in apiKeys"
                :key="apiKey.id"
                :class="{ 'is-disabled-identity': apiKey.disabled }"
              >
                <input
                  v-model="recipients"
                  form="matrix-secret-create"
                  type="checkbox"
                  :value="apiKey.id"
                  :aria-label="`Grant new secret to ${apiKey.name}`"
                />
              </td>
              <td class="matrix-create-column" aria-hidden="true"></td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <div v-if="totalChanges" class="changes-dock" role="status">
      <div class="changes-copy">
        <strong>
          {{ totalChanges }} pending change{{ totalChanges === 1 ? "" : "s" }}
        </strong>
        <span class="changes-meta">Review before applying</span>
        <ul class="changes-list">
          <li v-for="secretId in deletedSecretIds" :key="`delete:${secretId}`">
            <span class="change-action change-action--delete">Delete</span>
            <code>{{ secretId }}</code>
            <span class="change-detail">Encrypted secret and its grants</span>
          </li>
          <li v-for="change in accessChanges" :key="change.key">
            <span
              class="change-action"
              :class="`change-action--${change.action.toLowerCase()}`"
            >
              {{ change.action }}
            </span>
            <code>{{ change.secretId }}</code>
            <span class="change-detail">for {{ change.apiKeyName }}</span>
          </li>
        </ul>
      </div>
      <div class="actions">
        <button class="secondary" :disabled="busy" @click="resetChanges">
          Discard
        </button>
        <button :disabled="busy" @click="applyChanges">Apply changes</button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.access-panel {
  min-width: 0;
}
.matrix-credential {
  display: flex;
  align-items: center;
  gap: 1rem;
  padding: 0.85rem 1rem;
  border: 1px solid #4b806f;
  border-radius: 0.55rem;
  background: #102a2b;
}
.matrix-credential > div:first-child {
  flex: 1;
}
.matrix-credential p {
  margin: 0.2rem 0 0;
  color: var(--muted);
  font-size: 0.78rem;
}
.credential-value {
  display: none;
}
.copy-error {
  display: block;
  margin-top: 0.65rem;
  color: var(--red);
}
.access-matrix {
  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: 0.65rem;
  background: #0d192a;
}
.matrix-credential + .access-matrix {
  margin-top: 1.4rem;
}
.matrix-scroll {
  overflow-x: auto;
}
.access-matrix table {
  width: 100%;
  min-width: 52rem;
  border-collapse: collapse;
}
.access-matrix th,
.access-matrix td {
  padding: 0.85rem 0.9rem;
  border-bottom: 1px solid var(--line);
  text-align: center;
}
.access-matrix thead {
  position: relative;
  z-index: 2;
}
.access-matrix thead th {
  min-width: 9rem;
  color: var(--muted);
  background: #14243a;
  font-size: 0.76rem;
  font-weight: 700;
  vertical-align: bottom;
}
.access-matrix thead th:first-child,
.access-matrix tbody th {
  min-width: 20rem;
  text-align: left;
}
.access-matrix thead th:first-child {
  position: sticky;
  left: 0;
  z-index: 3;
}
.access-matrix tbody th {
  position: sticky;
  left: 0;
  z-index: 1;
  background: #0f1d30;
}
.access-matrix tbody tr:last-child th,
.access-matrix tbody tr:last-child td {
  border-bottom: 0;
}
.access-matrix td input {
  width: 1.1rem;
  height: 1.1rem;
  accent-color: var(--signal);
  cursor: pointer;
}
.matrix-create-column {
  width: 8.5rem;
  min-width: 8.5rem !important;
}
.matrix-create-column.is-creating {
  width: 15rem;
  min-width: 15rem !important;
}
.matrix-add-column {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  min-height: 2rem;
  padding: 0.32rem 0.55rem;
  white-space: nowrap;
  font-size: 0.7rem;
}
.matrix-add-column span {
  color: var(--signal);
  font-size: 1rem;
  line-height: 0.8;
}
.matrix-api-create {
  display: grid;
  gap: 0.55rem;
}
.matrix-api-create-actions {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 0.45rem;
}
.matrix-api-create-actions button {
  min-height: 2.15rem;
  padding: 0.4rem 0.55rem;
  font-size: 0.68rem;
}
.matrix-identity-heading {
  display: grid;
  justify-items: center;
  gap: 0.4rem;
}
.matrix-identity-heading small {
  color: var(--warning);
  font-size: 0.64rem;
}
.identity-toggle {
  min-height: 1.9rem;
  padding: 0.25rem 0.5rem;
  font-size: 0.68rem;
}
.is-disabled-identity {
  background: #242337 !important;
}
.matrix-secret-create {
  display: grid;
  gap: 0.65rem;
  padding-block: 0.2rem;
}
.matrix-secret-create strong {
  color: var(--ink);
  font-size: 0.86rem;
}
.matrix-secret-create textarea {
  min-height: 3.5rem;
}
.matrix-secret-create button {
  width: 100%;
}
.secret-create-row th,
.secret-create-row td {
  background: #132137;
}
.secret-create-row td {
  vertical-align: middle;
}
.secret-cell {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
}
.secret-copy {
  display: grid;
  min-width: 0;
  gap: 0.2rem;
}
.secret-copy code {
  color: var(--signal);
}
.secret-copy > span {
  color: var(--ink);
  font-size: 0.8rem;
  line-height: 1.4;
}
.secret-copy small {
  color: var(--warning);
  font-size: 0.7rem;
}
.matrix-delete {
  display: grid;
  width: 2.2rem;
  height: 2.2rem;
  flex: 0 0 auto;
  place-items: center;
  padding: 0.4rem;
}
.matrix-delete svg {
  width: 1.05rem;
  height: 1.05rem;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.is-delete-staged th,
.is-delete-staged td {
  background: #2a171d;
}
.is-delete-staged .secret-copy {
  opacity: 0.62;
  text-decoration: line-through;
}
.changes-dock {
  position: sticky;
  bottom: 1rem;
  z-index: 3;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1.25rem;
  margin: 1.4rem 0 0;
  padding: 0.9rem 1.35rem;
  border-top: 1px solid #4b806f;
  background: color-mix(in srgb, #102a2b 96%, transparent);
  box-shadow: 0 -0.75rem 2rem #0006;
  animation: dock-in 180ms ease-out;
}
.changes-copy {
  min-width: 0;
}
.changes-copy > strong {
  color: var(--signal);
  font-size: 0.82rem;
}
.changes-meta {
  margin-left: 0.55rem;
  color: var(--muted);
  font-size: 0.72rem;
}
.changes-list {
  display: grid;
  gap: 0.35rem;
  max-height: min(12rem, 35vh);
  margin: 0.5rem 0 0;
  padding: 0 0.25rem 0 0;
  overflow-y: auto;
  color: var(--muted);
  font-size: 0.72rem;
  list-style: none;
}
.changes-list li {
  display: grid;
  grid-template-columns: 4.1rem minmax(5rem, auto) minmax(10rem, 1fr);
  align-items: center;
  gap: 0.55rem;
  min-height: 1.6rem;
}
.changes-list code {
  color: var(--ink);
}
.change-action {
  width: fit-content;
  font-family: var(--mono);
  font-size: 0.66rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}
.change-action--grant {
  color: var(--signal);
}
.change-action--revoke,
.change-action--delete {
  color: var(--red);
}
.change-detail {
  color: var(--muted);
}
@keyframes dock-in {
  from {
    opacity: 0.2;
    transform: translateY(0.6rem);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}
@media (max-width: 640px) {
  .matrix-credential,
  .changes-dock {
    align-items: stretch;
    flex-direction: column;
  }
  .changes-meta {
    display: block;
    margin: 0.2rem 0 0;
  }
  .changes-list li {
    grid-template-columns: 4.1rem minmax(4.5rem, auto) minmax(7rem, 1fr);
  }
}
@media (prefers-reduced-motion: reduce) {
  .changes-dock {
    animation: none;
  }
}
</style>
