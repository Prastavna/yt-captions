<script setup lang="ts">
import CurrentVideoCard from "../../../components/CurrentVideoCard.vue";
import { useCurrentVideo } from "../../../composables/useCurrentVideo";

const { videoId, loading } = useCurrentVideo();
</script>

<template>
  <section class="space-y-4 p-4">
    <header class="space-y-1">
      <h1 class="text-highlighted text-lg font-semibold">Browse captions</h1>
      <p class="text-muted text-sm">Pick a community submission for this video and language.</p>
    </header>

    <CurrentVideoCard :video-id="videoId" :loading="loading" />

    <div class="border-default rounded-lg border border-dashed p-6 text-center">
      <p class="text-muted text-sm">
        Community listings arrive once the API is wired up (Phase 5).
      </p>
    </div>
  </section>
</template>
