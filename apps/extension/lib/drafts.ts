import { storage } from "wxt/utils/storage";
import type { Draft } from "./editor-model";

type DraftMap = Record<string, Draft>;

/**
 * Drafts live in storage.local (they can be large and are device-specific).
 * One key per video+language keeps loading simple and lets users keep working
 * on several translations independently.
 */
export const draftsStorage = storage.defineItem<DraftMap>("local:drafts", {
  fallback: {},
});

export function draftKey(videoId: string, language: string): string {
  return `${videoId}:${language}`;
}

export async function loadDraft(videoId: string, language: string): Promise<Draft | null> {
  const drafts = await draftsStorage.getValue();
  return drafts[draftKey(videoId, language)] ?? null;
}

export async function saveDraft(draft: Draft): Promise<void> {
  const drafts = await draftsStorage.getValue();
  await draftsStorage.setValue({
    ...drafts,
    [draftKey(draft.videoId, draft.language)]: {
      ...draft,
      updatedAt: new Date().toISOString(),
    },
  });
}

export async function deleteDraft(videoId: string, language: string): Promise<void> {
  const drafts = { ...(await draftsStorage.getValue()) };
  delete drafts[draftKey(videoId, language)];
  await draftsStorage.setValue(drafts);
}
