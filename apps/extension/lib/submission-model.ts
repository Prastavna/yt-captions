import type { CaptionDetail, CaptionSegment, CaptionStatus } from "@yt-captions/shared";

/**
 * A caption the author can see locally. `synced` is false while a submission
 * is waiting for the API (offline or transient failure); the background sync
 * replaces it with the server copy when possible.
 */
export interface LocalSubmission {
  id: string;
  videoId: string;
  language: string;
  title: string;
  segments: CaptionSegment[];
  createdAt: string;
  updatedAt: string;
  status: CaptionStatus;
  synced: boolean;
  authorName: string | null;
}

export function submissionFromCaption(caption: CaptionDetail): LocalSubmission {
  return {
    id: caption.id,
    videoId: caption.videoId,
    language: caption.language,
    title: caption.title ?? "",
    segments: caption.segments,
    createdAt: caption.createdAt,
    updatedAt: caption.updatedAt,
    status: caption.status,
    synced: true,
    authorName: caption.authorName,
  };
}

/**
 * Picks the caption to render: newest first, and an exact language match wins
 * over other languages so a viewer's default language is respected. Returns
 * null when this video has no usable submissions.
 */
export function pickSubmission(
  submissions: readonly LocalSubmission[],
  videoId: string,
  language: string | null,
): LocalSubmission | null {
  const forVideo = submissions.filter(
    (item) => item.videoId === videoId && item.status !== "removed",
  );
  if (forVideo.length === 0) return null;

  const newest = (items: LocalSubmission[]): LocalSubmission | null =>
    [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;

  if (language !== null) {
    const exact = forVideo.filter((item) => item.language === language);
    if (exact.length > 0) return newest(exact);
  }

  return newest(forVideo);
}
