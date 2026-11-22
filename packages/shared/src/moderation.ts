import { normalizeLine, type CaptionSegment } from "./caption";

/**
 * Repetition analysis is a moderation signal, not validation.
 *
 * Songs repeat their choruses, so a high share of repeated lines is normal and
 * must never block authoring or submission. These helpers exist for the API's
 * moderation queue (Phase 4) and are deliberately conservative.
 */

export interface RepetitionStats {
  lines: number;
  /** Distinct lines after case/whitespace normalisation. */
  uniqueLines: number;
  /** Lines whose text occurs more than once, as a share of all lines (0–1). */
  repeatedShare: number;
  /** Longest run of consecutive identical lines. */
  longestRun: number;
}

export const FILLER_LIMITS = {
  /** Below this many lines, repetition is never suspicious. */
  minLines: 20,
  /** A 20+ line caption built from at most this many distinct lines is filler. */
  maxUniqueLines: 3,
} as const;

export function repetitionStats(segments: readonly CaptionSegment[]): RepetitionStats {
  const counts = new Map<string, number>();
  let longestRun = 0;
  let run = 0;
  let previous = "";

  for (const segment of segments) {
    const key = normalizeLine(segment.text);
    counts.set(key, (counts.get(key) ?? 0) + 1);

    run = key === previous ? run + 1 : 1;
    previous = key;
    longestRun = Math.max(longestRun, run);
  }

  const lines = segments.length;
  const repeated = [...counts.values()]
    .filter((count) => count > 1)
    .reduce((sum, count) => sum + count, 0);

  return {
    lines,
    uniqueLines: counts.size,
    repeatedShare: lines === 0 ? 0 : repeated / lines,
    longestRun,
  };
}

/**
 * Flags captions that are a handful of phrases repeated for 20+ lines — the
 * shape of spam, not of a song with a chorus.
 */
export function looksLikeFiller(segments: readonly CaptionSegment[]): boolean {
  if (segments.length < FILLER_LIMITS.minLines) return false;
  return repetitionStats(segments).uniqueLines <= FILLER_LIMITS.maxUniqueLines;
}
