<script setup lang="ts">
import { browser } from "wxt/browser";
import CurrentVideoCard from "../../../components/CurrentVideoCard.vue";
import { useCurrentVideo } from "../../../composables/useCurrentVideo";

const { videoId, loading } = useCurrentVideo();

async function openEditor(): Promise<void> {
  if (videoId.value === null) return;
  const url = browser.runtime.getURL("/editor.html");
  await browser.tabs.create({ url: `${url}?videoId=${videoId.value}` });
  window.close();
}
</script>

<template>
  <section class="space-y-4 p-4">
    <header class="space-y-1">
      <h1 class="text-highlighted text-lg font-semibold">Submit captions</h1>
      <p class="text-muted text-sm">Author timed lyrics for the video you are watching.</p>
    </header>

    <CurrentVideoCard :video-id="videoId" :loading="loading" />

    <div class="border-default space-y-3 rounded-lg border border-dashed p-4 text-center">
      <p class="text-muted text-sm">
        Paste the lyrics, then tap along with the song. Drafts save automatically.
      </p>
      <UButton size="sm" :disabled="videoId === null" @click="openEditor"> Open editor </UButton>
    </div>
  </section>
</template>
