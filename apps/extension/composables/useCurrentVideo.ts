import { onMounted, ref } from "vue";
import { browser } from "wxt/browser";
import { getVideoId } from "../lib/video-id";

/** Resolves the video id of the active tab (requires the `activeTab` grant). */
export function useCurrentVideo() {
  const videoId = ref<string | null>(null);
  const loading = ref(true);

  onMounted(async () => {
    try {
      const [tab] = await browser.tabs.query({
        active: true,
        currentWindow: true,
      });
      videoId.value = tab?.url !== undefined ? getVideoId(tab.url) : null;
    } finally {
      loading.value = false;
    }
  });

  return { videoId, loading };
}
