import { storage } from "wxt/utils/storage";
import type { CaptionDetail, CaptionSegment, CaptionStatus } from "@yt-captions/shared";
import { pickSubmission, submissionFromCaption, type LocalSubmission } from "./submission-model";

/**
 * Local submission cache. Server rows are mirrored here so the overlay can
 * render immediately (and offline); rows with `synced: false` are queued for
 * the background sync.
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

type StoredSubmission = Partial<LocalSubmission> & {
  id?: string;
  videoId?: string;
  language?: string;
  title?: string;
  segments?: CaptionSegment[];
  createdAt?: string;
  status?: CaptionStatus;
};

function normalize(id: string, value: StoredSubmission): LocalSubmission | null {
  if (
    typeof value.videoId !== "string" ||
    typeof value.language !== "string" ||
    !Array.isArray(value.segments)
  ) {
    return null;
  }

  const createdAt = value.createdAt ?? new Date(0).toISOString();
  return {
    id: value.id ?? id,
    videoId: value.videoId,
    language: value.language,
    title: value.title ?? "",
    segments: value.segments,
    createdAt,
    updatedAt: value.updatedAt ?? createdAt,
    status: value.status ?? "pending",
    // Rows written before the API existed are local-only.
    synced: value.synced ?? false,
    authorName: value.authorName ?? null,
  };
}

async function readAll(): Promise<Record<string, LocalSubmission>> {
  const stored = (await submissionsStorage.getValue()) as Record<string, StoredSubmission>;
  const normalized: Record<string, LocalSubmission> = {};
  for (const [id, value] of Object.entries(stored)) {
    const item = normalize(id, value);
    if (item !== null) normalized[item.id] = item;
  }
  return normalized;
}

function newestFirst(list: LocalSubmission[]): LocalSubmission[] {
  return [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function listSubmissions(videoId: string): Promise<LocalSubmission[]> {
  const all = await readAll();
  return newestFirst(Object.values(all).filter((item) => item.videoId === videoId));
}

export async function listUnsynced(): Promise<LocalSubmission[]> {
  const all = await readAll();
  return newestFirst(Object.values(all).filter((item) => !item.synced));
}

export async function listAllSubmissions(): Promise<LocalSubmission[]> {
  return newestFirst(Object.values(await readAll()));
}

/** Stores a local-only submission (offline fallback / optimistic save). */
export async function saveSubmission(input: NewSubmission): Promise<LocalSubmission> {
  const now = new Date().toISOString();
  const submission: LocalSubmission = {
    ...input,
    id: crypto.randomUUID(),
    createdAt: now,
    updatedAt: now,
    status: "pending",
    synced: false,
    authorName: null,
  };

  const all = await readAll();
  await submissionsStorage.setValue({ ...all, [submission.id]: submission });
  return submission;
}

/** Mirrors a server caption for instant rendering. */
export async function cacheSubmission(caption: CaptionDetail): Promise<LocalSubmission> {
  const submission = submissionFromCaption(caption);
  const all = await readAll();
  await submissionsStorage.setValue({ ...all, [submission.id]: submission });
  return submission;
}

/** Replaces a queued local row with the server copy after a successful sync. */
export async function replaceSubmission(
  localId: string,
  caption: CaptionDetail,
): Promise<LocalSubmission> {
  const submission = submissionFromCaption(caption);
  const all = await readAll();
  delete all[localId];
  await submissionsStorage.setValue({ ...all, [submission.id]: submission });
  return submission;
}

export async function markSubmissionSynced(id: string, caption: CaptionDetail): Promise<void> {
  await replaceSubmission(id, caption);
}

export async function deleteSubmission(id: string): Promise<void> {
  const all = await readAll();
  delete all[id];
  await submissionsStorage.setValue(all);
}

/** Caption to render for a video, optionally filtered by language. */
export async function activeSubmissionFor(
  videoId: string,
  language: string | null,
): Promise<LocalSubmission | null> {
  const all = await readAll();
  return pickSubmission(Object.values(all), videoId, language);
}

export function watchSubmissions(callback: () => void): () => void {
  return submissionsStorage.watch(() => callback());
}
