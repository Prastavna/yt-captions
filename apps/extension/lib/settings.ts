import { storage } from "wxt/utils/storage";
import { defaultSettings, parseSettings, type Settings } from "@yt-captions/shared";

/**
 * Settings live in `storage.sync` (small, cross-device). Drafts, auth tokens and
 * caches belong in `storage.local` instead.
 */
export const settingsStorage = storage.defineItem<Settings>("sync:settings", {
  fallback: defaultSettings,
});

export async function loadSettings(): Promise<Settings> {
  return parseSettings(await settingsStorage.getValue());
}

export function watchSettings(callback: (settings: Settings) => void): () => void {
  return settingsStorage.watch((value) => callback(parseSettings(value)));
}
