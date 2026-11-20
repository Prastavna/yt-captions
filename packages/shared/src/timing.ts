import type { CaptionSegment } from "./caption";

/**
 * Returns the line visible at `timeMs`, or null in gaps/before/after.
 * Ends are exclusive so back-to-back lines never both match.
 *
 * Binary search: captions can hold up to 2,000 lines and this runs every frame.
 */
export function findActiveSegment(
  segments: readonly CaptionSegment[],
  timeMs: number,
): CaptionSegment | null {
  let low = 0;
  let high = segments.length - 1;
  let found = -1;

  while (low <= high) {
    const mid = (low + high) >> 1;
    const segment = segments[mid]!;
    if (segment.start <= timeMs) {
      found = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  if (found === -1) return null;
  const segment = segments[found]!;
  return timeMs < segment.end ? segment : null;
}

/**
 * Applies the user's sync offset. Positive offsets delay captions, so they
 * look at an earlier point in the video.
 */
export function activeSegmentAt(
  segments: readonly CaptionSegment[],
  timeMs: number,
  syncOffsetMs = 0,
): CaptionSegment | null {
  return findActiveSegment(segments, timeMs - syncOffsetMs);
}
