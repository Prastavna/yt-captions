import { reactive } from "vue";
import { defaultSettings, type Settings } from "@yt-captions/shared";

/**
 * Reactive bridge between the content script (which loads settings from
 * storage) and the Vue overlay (which renders them).
 */
export const overlayState = reactive<{ settings: Settings }>({
  settings: structuredClone(defaultSettings),
});
