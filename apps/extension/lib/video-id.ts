const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

/**
 * Extract the YouTube video id from a URL.
 * Only watch pages are supported in v1 (Shorts and embeds are intentionally
 * ignored).
 */
export function getVideoId(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }

  if (parsed.hostname !== "www.youtube.com" && parsed.hostname !== "youtube.com") {
    return null;
  }

  if (parsed.pathname !== "/watch") return null;

  const videoId = parsed.searchParams.get("v");
  return videoId !== null && VIDEO_ID_RE.test(videoId) ? videoId : null;
}

/** Stable key used to remember the caption a viewer picked per video+language. */
export function preferredCaptionKey(videoId: string, language: string): string {
  return `${videoId}:${language}`;
}
