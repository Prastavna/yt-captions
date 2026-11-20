import { reactive } from "vue";
import { defaultSettings, type Settings } from "@yt-captions/shared";

let hintTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * Reactive bridge between the content script (which loads settings and drives
 * playback timing) and the Vue overlay.
 */
export const overlayState = reactive<{
  settings: Settings;
  /** Currently visible line, empty when nothing should render. */
  text: string;
  /** Transient status pill, e.g. sync offset changes. */
  hint: string | null;
}>({
  settings: structuredClone(defaultSettings),
  text: "",
  hint: null,
});

export function showOverlayHint(text: string): void {
  overlayState.hint = text;
  if (hintTimer !== undefined) clearTimeout(hintTimer);
  hintTimer = setTimeout(() => {
    overlayState.hint = null;
  }, 1_200);
}
