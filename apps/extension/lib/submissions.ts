import { storage } from "wxt/utils/storage";
import type { CaptionSegment } from "@yt-captions/shared";
import { pickSubmission, type LocalSubmission } from "./submission-model";

/**
 * Local submission store. It is the author's copy until the API exists; the
 * shape matches what the server will accept so syncing is additive.
 */
export const submissionsStorage = storage.defineItem<Record<string, LocalSubmission>>(
  "local:submissions",
  { fallback: {} },
);

export interface NewSubmission {
  videoId: string;
  language: string;
  title: string;
  segments: CaptionSegment[];
}

function newestFirst(list: LocalSubmission[]): LocalSubmission[] {
  return [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function listSubmissions(videoId: string): Promise<LocalSubmission[]> {
  const all = await submissionsStorage.getValue();
  return newestFirst(Object.values(all).filter((item) => item.videoId === videoId));
}

export async function saveSubmission(input: NewSubmission): Promise<LocalSubmission> {
  const submission: LocalSubmission = {
    ...input,
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    status: "pending",
  };

  const all = await submissionsStorage.getValue();
  await submissionsStorage.setValue({ ...all, [submission.id]: submission });
  return submission;
}

export async function deleteSubmission(id: string): Promise<void> {
  const all = { ...(await submissionsStorage.getValue()) };
  delete all[id];
  await submissionsStorage.setValue(all);
}

/** Caption to render for a video, optionally filtered by language. */
export async function activeSubmissionFor(
  videoId: string,
  language: string | null,
): Promise<LocalSubmission | null> {
  const all = await submissionsStorage.getValue();
  return pickSubmission(Object.values(all), videoId, language);
}

export function watchSubmissions(callback: () => void): () => void {
  return submissionsStorage.watch(() => callback());
}
