<script setup lang="ts">
import CurrentVideoCard from "../../../components/CurrentVideoCard.vue";
import { useCurrentVideo } from "../../../composables/useCurrentVideo";

const { videoId, loading } = useCurrentVideo();
</script>

<template>
  <section class="space-y-4 p-4">
    <header class="space-y-1">
      <h1 class="text-highlighted text-lg font-semibold">Submit captions</h1>
      <p class="text-muted text-sm">Author timed lyrics for the video you are watching.</p>
    </header>

    <CurrentVideoCard :video-id="videoId" :loading="loading" />

    <div class="border-default rounded-lg border border-dashed p-6 text-center">
      <p class="text-muted text-sm">The tap-to-sync editor arrives in Phase 3.</p>
      <UButton class="mt-3" size="sm" :disabled="videoId === null"> Start editor </UButton>
    </div>
  </section>
</template>
