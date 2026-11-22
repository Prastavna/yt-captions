import { reactive } from "vue";
import { defaultSettings, type Settings } from "@yt-captions/shared";

let hintTimer: ReturnType<typeof setTimeout> | undefined;

export interface CaptionChoice {
  id: string;
  language: string;
  title: string | null;
  score: number;
  lineCount: number;
}

/**
 * Reactive bridge between the content script (which loads settings, drives
 * playback timing and owns the editor drawer) and the Vue apps.
 */
export const overlayState = reactive<{
  settings: Settings;
  /** Currently visible line, empty when nothing should render. */
  text: string;
  /** Transient status pill, e.g. sync offset changes. */
  hint: string | null;
  /** Playback position in seconds, updated every frame by the content script. */
  time: number;
  /** Playback duration in seconds; 0 while unknown. */
  duration: number;
  playing: boolean;
  /**
   * Pixels of the player covered by the editor drawer. Centered caption
   * positions add this to their right padding so the active line stays visible.
   */
  captionInsetRight: number;
  /** Published captions for the current video/language (overlay picker). */
  captions: CaptionChoice[];
  /** Current video, used to remember the picker choice. */
  videoId: string | null;
  pickerOpen: boolean;
  /** Set by the content script; applies a picker choice. */
  selectCaption: ((choice: CaptionChoice) => void) | null;
}>({
  settings: structuredClone(defaultSettings),
  text: "",
  hint: null,
  time: 0,
  duration: 0,
  playing: false,
  captionInsetRight: 0,
  captions: [],
  videoId: null,
  pickerOpen: false,
  selectCaption: null,
});

export function showOverlayHint(text: string): void {
  overlayState.hint = text;
  if (hintTimer !== undefined) clearTimeout(hintTimer);
  hintTimer = setTimeout(() => {
    overlayState.hint = null;
  }, 1_200);
}
