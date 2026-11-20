import { ref, watch } from "vue";
import {
  applyPreset,
  defaultSettings,
  parseSettings,
  type Settings,
  type SettingsPreset,
} from "@yt-captions/shared";
import { loadSettings, settingsStorage, watchSettings } from "../lib/settings";

const settings = ref<Settings>(structuredClone(defaultSettings));
const loaded = ref(false);

let initialized = false;
let remoteUpdate = false;
let persistTimer: ReturnType<typeof setTimeout> | null = null;

function schedulePersist(): void {
  if (!loaded.value) return;
  if (persistTimer !== null) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    persistTimer = null;
    void settingsStorage.setValue(parseSettings(settings.value));
  }, 200);
}

function assign(next: Settings): void {
  // `flush: "sync"` makes this flag reliable: the watcher fires inside the
  // assignment, sees it is a remote/normalized change, and skips persisting.
  remoteUpdate = true;
  settings.value = next;
  remoteUpdate = false;
}

function init(): void {
  if (initialized) return;
  initialized = true;

  watch(
    settings,
    () => {
      if (!remoteUpdate) schedulePersist();
    },
    { deep: true, flush: "sync" },
  );

  void loadSettings().then((value) => {
    assign(value);
    loaded.value = true;
  });

  watchSettings((value) => {
    assign(value);
  });
}

/**
 * Shared settings state for popup pages. Mutations persist automatically
 * (debounced); storage changes from other windows are picked up live.
 */
export function useSettings() {
  init();

  function usePreset(preset: SettingsPreset): void {
    settings.value = applyPreset(parseSettings(settings.value), preset);
  }

  async function reset(): Promise<void> {
    const value = structuredClone(defaultSettings);
    assign(value);
    await settingsStorage.setValue(value);
  }

  return { settings, loaded, usePreset, reset };
}
