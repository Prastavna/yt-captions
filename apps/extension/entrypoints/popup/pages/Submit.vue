<script setup lang="ts">
import { ref } from "vue";
import { browser } from "wxt/browser";
import AuthCard from "../../../components/AuthCard.vue";
import CurrentVideoCard from "../../../components/CurrentVideoCard.vue";
import { useCurrentVideo } from "../../../composables/useCurrentVideo";
import { t } from "../../../lib/i18n";

const { videoId, loading } = useCurrentVideo();
const error = ref<string | null>(null);

async function openEditor(): Promise<void> {
  error.value = null;
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined) {
    error.value = "No active tab to open the editor in.";
    return;
  }

  try {
    await browser.tabs.sendMessage(tab.id, { type: "ytc:editor", action: "open" });
    window.close();
  } catch {
    // The content script is only injected on watch pages and disappears when
    // the extension reloads.
    error.value = "Couldn't reach the page. Reload the YouTube tab and try again.";
  }
}
</script>

<template>
  <section class="space-y-4 p-4">
    <header class="space-y-1">
      <h1 class="text-highlighted text-lg font-semibold">{{ t("submit.title") }}</h1>
      <p class="text-muted text-sm">{{ t("submit.subtitle") }}</p>
    </header>

    <AuthCard />
    <CurrentVideoCard :video-id="videoId" :loading="loading" />

    <div class="border-default space-y-3 rounded-lg border border-dashed p-4 text-center">
      <p class="text-muted text-sm">
        Paste the lyrics and tap along, or import an SRT/VTT file. Drafts save automatically.
      </p>
      <UButton size="sm" :disabled="videoId === null" @click="openEditor">
        {{ t("submit.openEditor") }}
      </UButton>
      <p class="text-muted text-xs">{{ t("submit.hotkey") }}</p>
      <p class="text-muted text-xs">{{ t("submit.reviewHint") }}</p>
      <p v-if="error !== null" class="text-error text-xs">{{ error }}</p>
    </div>
  </section>
</template>
