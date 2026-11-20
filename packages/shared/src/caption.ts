import { z } from "zod";

/** YouTube video ids are 11 URL-safe base64 characters. */
export const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;

export const LIMITS = {
  maxSegments: 2_000,
  maxPayloadBytes: 256 * 1024,
  maxLineChars: 500,
  minSegmentMs: 300,
  maxDurationMs: 3 * 60 * 60 * 1_000,
  /** Share of duplicate lines above which a caption is treated as spam. */
  maxDuplicateLineRatio: 0.4,
  /** Duplicate detection only kicks in for captions with at least this many lines. */
  duplicateCheckMinLines: 5,
  maxTitleChars: 120,
  maxLanguageChars: 35,
} as const;

export const captionSegmentSchema = z.object({
  start: z.number().int().min(0).max(LIMITS.maxDurationMs),
  end: z.number().int().min(0).max(LIMITS.maxDurationMs),
  text: z.string().trim().min(1).max(LIMITS.maxLineChars),
});

export type CaptionSegment = z.infer<typeof captionSegmentSchema>;

export interface CaptionInput {
  videoId: string;
  language: string;
  title?: string;
  segments: CaptionSegment[];
}

export const captionInputSchema = z
  .object({
    videoId: z.string().regex(VIDEO_ID_PATTERN, "invalid YouTube video id"),
    language: z.string().min(2).max(LIMITS.maxLanguageChars),
    title: z.string().trim().min(1).max(LIMITS.maxTitleChars).optional(),
    segments: z.array(captionSegmentSchema).min(1).max(LIMITS.maxSegments),
  })
  .superRefine((caption, ctx) => {
    for (const problem of findSegmentProblems(caption.segments)) {
      ctx.addIssue({
        code: "custom",
        message: problem.message,
        path: problem.path,
      });
    }

    const bytes = payloadBytes(caption.segments);
    if (bytes > LIMITS.maxPayloadBytes) {
      ctx.addIssue({
        code: "custom",
        message: `caption payload is ${bytes} bytes, limit is ${LIMITS.maxPayloadBytes}`,
        path: ["segments"],
      });
    }
  });

export interface SegmentProblem {
  path: (string | number)[];
  message: string;
}

export function normalizeLine(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Semantic validation shared by the editor and the API. Structural constraints
 * (types, lengths) are handled by `captionInputSchema`.
 */
export function findSegmentProblems(segments: CaptionSegment[]): SegmentProblem[] {
  const problems: SegmentProblem[] = [];
  const lineCounts = new Map<string, number>();
  let previousStart = -1;

  segments.forEach((segment, index) => {
    if (segment.end <= segment.start) {
      problems.push({
        path: [index, "end"],
        message: "end must be after start",
      });
    } else if (segment.end - segment.start < LIMITS.minSegmentMs) {
      problems.push({
        path: [index, "end"],
        message: `line must last at least ${LIMITS.minSegmentMs}ms`,
      });
    }

    if (segment.start < previousStart) {
      problems.push({
        path: [index, "start"],
        message: "line starts must not go backwards",
      });
    } else if (index > 0 && segment.start < segments[index - 1]!.end) {
      problems.push({
        path: [index, "start"],
        message: "lines must not overlap",
      });
    }
    previousStart = segment.start;

    const key = normalizeLine(segment.text);
    lineCounts.set(key, (lineCounts.get(key) ?? 0) + 1);
  });

  if (segments.length >= LIMITS.duplicateCheckMinLines) {
    const duplicateLines = [...lineCounts.values()]
      .filter((count) => count > 1)
      .reduce((sum, count) => sum + count, 0);
    if (duplicateLines / segments.length > LIMITS.maxDuplicateLineRatio) {
      problems.push({
        path: ["segments"],
        message: "too many repeated lines",
      });
    }
  }

  const first = segments[0];
  const last = segments[segments.length - 1];
  if (first !== undefined && last !== undefined) {
    if (last.end - first.start > LIMITS.maxDurationMs) {
      problems.push({
        path: ["segments"],
        message: `caption is longer than ${LIMITS.maxDurationMs / 3_600_000} hours`,
      });
    }
  }

  return problems;
}

export function payloadBytes(segments: CaptionSegment[]): number {
  return new TextEncoder().encode(JSON.stringify(segments)).byteLength;
}

/** Canonical, order-preserving signature used for duplicate detection. */
export function canonicalSegments(segments: CaptionSegment[]): string {
  return segments
    .map((segment) => `${segment.start}-${segment.end}-${normalizeLine(segment.text)}`)
    .join("\n");
}

/** SHA-256 hex digest of the canonical segment list (WebCrypto). */
export async function hashSegments(segments: CaptionSegment[]): Promise<string> {
  const data = new TextEncoder().encode(canonicalSegments(segments));
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** MVP ranking: net votes. */
export function computeScore(upvotes: number, downvotes: number): number {
  return upvotes - downvotes;
}
