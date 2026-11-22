import type { CaptionSegment } from "@yt-captions/shared";

/**
 * A caption saved by the author. Until the API exists these live in
 * `storage.local` only, as `pending`: the author sees them, nobody else does.
 * The server will later add synced/approved states and keep the same shape.
 */
export type LocalSubmissionStatus = "pending";

export interface LocalSubmission {
  id: string;
  videoId: string;
  language: string;
  title: string;
  segments: CaptionSegment[];
  createdAt: string;
  status: LocalSubmissionStatus;
}

/**
 * Picks the caption to render: newest first, and an exact language match wins
 * over other languages so a viewer's default language is respected. Returns
 * null when this video has no submissions at all.
 */
export function pickSubmission(
  submissions: readonly LocalSubmission[],
  videoId: string,
  language: string | null,
): LocalSubmission | null {
  const forVideo = submissions.filter((item) => item.videoId === videoId);
  if (forVideo.length === 0) return null;

  const newest = (items: LocalSubmission[]): LocalSubmission | null =>
    [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;

  if (language !== null) {
    const exact = forVideo.filter((item) => item.language === language);
    if (exact.length > 0) return newest(exact);
  }

  return newest(forVideo);
}
