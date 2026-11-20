<script setup lang="ts">
defineProps<{ videoId: string | null; loading: boolean }>();
</script>

<template>
  <div class="border-default bg-elevated/40 rounded-lg border p-3">
    <p v-if="loading" class="text-muted text-sm">Detecting current video…</p>
    <template v-else-if="videoId">
      <p class="text-muted text-xs">Current video</p>
      <p class="text-highlighted font-mono text-sm">{{ videoId }}</p>
    </template>
    <p v-else class="text-muted text-sm">Open a YouTube watch page to continue.</p>
  </div>
</template>
