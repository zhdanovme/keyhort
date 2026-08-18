<script setup lang="ts">
defineProps<{ masterKey: string }>();
defineEmits<{ hide: [] }>();
</script>

<template>
  <section class="master-key panel">
    <div>
      <p class="eyebrow">Save now — shown once</p>
      <h2>Your master key</h2>
    </div>
    <code data-testid="master-key">{{ masterKey }}</code>
    <p>
      If you lose this key, encrypted Vault contents cannot be recovered. It is
      held in browser memory for this session and is not written to disk.
    </p>
    <button class="quiet" @click="$emit('hide')">I saved it — hide</button>
  </section>
</template>
