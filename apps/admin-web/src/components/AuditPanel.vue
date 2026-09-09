<script setup lang="ts">
import type { AuditEvent } from "../api";

defineProps<{ events: AuditEvent[] }>();

function formatTimestamp(timestamp: string): string {
  return new Date(timestamp).toLocaleString();
}

function maskID(id: string): string {
  if (id.length <= 4) return "***";
  const edgeLength = id.length >= 7 ? 3 : 2;
  return `${id.slice(0, edgeLength)}***${id.slice(-edgeLength)}`;
}
</script>

<template>
  <section class="panel audit-panel">
    <div class="page-heading">
      <div>
        <h2>Retrieval audit</h2>
        <p>Review secret access attempts and their recorded reasons.</p>
      </div>
    </div>

    <div v-if="events.length" class="audit-table-wrap">
      <table data-testid="audit-table">
        <thead>
          <tr>
            <th>Time</th>
            <th>Identity</th>
            <th>Secret</th>
            <th>Result</th>
            <th>Reason</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="event in events" :key="event.request_id">
            <td>
              <time :datetime="event.timestamp">
                {{ formatTimestamp(event.timestamp) }}
              </time>
            </td>
            <td>
              <strong>{{ event.actor_name }}</strong>
              <small
                ><code>{{ maskID(event.actor_id) }}</code></small
              >
            </td>
            <td>
              <code>{{ maskID(event.secret_id) }}</code>
            </td>
            <td>
              <span
                class="audit-result"
                :class="`audit-result--${event.result}`"
              >
                {{ event.result }}
              </span>
            </td>
            <td>
              <span>{{ event.reason }}</span>
              <small v-if="!event.actor_trusted">Untrusted actor</small>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-else class="empty">No retrieval attempts recorded yet.</p>
  </section>
</template>
