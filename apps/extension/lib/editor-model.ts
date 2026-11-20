import { captionInputSchema, LIMITS, type CaptionSegment } from "@yt-captions/shared";

export interface DraftLine {
  text: string;
  startMs: number | null;
  endMs: number | null;
}

export interface Draft {
  videoId: string;
  language: string;
  title: string;
  lines: DraftLine[];
  updatedAt: string;
}

export function createDraft(videoId: string, language: string, lines: DraftLine[] = []): Draft {
  return {
    videoId,
    language,
    title: "",
    lines,
    updatedAt: new Date().toISOString(),
  };
}

/** Splits pasted lyrics into clean lines, dropping blanks and overflow. */
export function parseLyrics(input: string): DraftLine[] {
  return input
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .slice(0, LIMITS.maxSegments)
    .map((text) => ({ text, startMs: null, endMs: null }));
}

export function cloneLines(lines: readonly DraftLine[]): DraftLine[] {
  return lines.map((line) => ({ ...line }));
}

/**
 * Stamps the start of a line and closes the previous line at the same moment.
 * Re-stamping a line clears its old end; the editor can then re-close it.
 */
export function stampStart(
  lines: readonly DraftLine[],
  index: number,
  timeMs: number,
): DraftLine[] {
  const next = cloneLines(lines);
  const line = next[index];
  if (line === undefined) return next;

  line.startMs = timeMs;
  line.endMs = null;

  const previous = next[index - 1];
  if (
    previous !== undefined &&
    previous.startMs !== null &&
    (previous.endMs === null || previous.endMs > timeMs)
  ) {
    previous.endMs = timeMs;
  }

  return next;
}

export function setLineTime(
  lines: readonly DraftLine[],
  index: number,
  field: "startMs" | "endMs",
  timeMs: number | null,
): DraftLine[] {
  const next = cloneLines(lines);
  const line = next[index];
  if (line !== undefined) line[field] = timeMs;
  return next;
}

/** Closes a line at `timeMs`, ignoring attempts to end before the start. */
export function closeLine(lines: readonly DraftLine[], index: number, timeMs: number): DraftLine[] {
  const next = cloneLines(lines);
  const line = next[index];
  if (line !== undefined && line.startMs !== null && timeMs > line.startMs) {
    line.endMs = timeMs;
  }
  return next;
}

/**
 * Converts draft lines into API segments. A missing end time is inferred from
 * the next started line; `incomplete` lists lines that cannot be timed yet.
 */
export function buildSegments(lines: readonly DraftLine[]): {
  segments: CaptionSegment[];
  incomplete: number[];
} {
  const segments: CaptionSegment[] = [];
  const incomplete: number[] = [];
  const started = lines
    .map((line, index) => ({ line, index }))
    .filter((entry) => entry.line.startMs !== null);

  for (let position = 0; position < started.length; position += 1) {
    const entry = started[position]!;
    const startMs = entry.line.startMs!;
    let endMs = entry.line.endMs;

    if (endMs === null) {
      const next = started[position + 1];
      if (next !== undefined && next.line.startMs !== null && next.line.startMs > startMs) {
        endMs = next.line.startMs;
      }
    }

    if (endMs === null || endMs <= startMs) {
      incomplete.push(entry.index);
      continue;
    }

    segments.push({ start: startMs, end: endMs, text: entry.line.text });
  }

  lines.forEach((line, index) => {
    if (line.startMs === null) incomplete.push(index);
  });

  return {
    segments,
    incomplete: [...new Set(incomplete)].sort((a, b) => a - b),
  };
}

/** Human-readable blockers shown in the editor before submission. */
export function draftProblems(draft: Draft): string[] {
  const problems: string[] = [];
  const { segments, incomplete } = buildSegments(draft.lines);

  if (draft.lines.length === 0) problems.push("Paste lyrics to get started");
  if (incomplete.length > 0) {
    problems.push(
      incomplete.length === 1
        ? "1 line still needs timing"
        : `${incomplete.length} lines still need timing`,
    );
  }
  if (segments.length > 0) {
    const result = captionInputSchema.safeParse({
      videoId: draft.videoId,
      language: draft.language,
      title: draft.title.length > 0 ? draft.title : undefined,
      segments,
    });
    if (!result.success) {
      problems.push(...result.error.issues.map((issue) => issue.message));
    }
  }

  return problems;
}

/** Index of the line that should be stamped next. */
export function nextUntimedIndex(lines: readonly DraftLine[], from: number): number {
  for (let index = Math.max(0, from); index < lines.length; index += 1) {
    if (lines[index]!.startMs === null) return index;
  }
  return lines.length;
}

export function formatTime(ms: number | null): string {
  if (ms === null) return "--:--.--";
  const clamped = Math.max(0, ms);
  const minutes = Math.floor(clamped / 60_000);
  const seconds = Math.floor((clamped % 60_000) / 1_000);
  const centiseconds = Math.floor((clamped % 1_000) / 10);
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${String(centiseconds).padStart(2, "0")}`;
}

/** Accepts `mm:ss.cc`, `ss.cc` or plain seconds; returns milliseconds. */
export function parseTimeInput(value: string): number | null {
  const trimmed = value.trim();
  if (trimmed === "") return null;

  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    return Math.round(Number(trimmed) * 1_000);
  }

  const match = /^(\d+):(\d{1,2})(?:\.(\d{1,3}))?$/.exec(trimmed);
  if (match === null) return null;

  const minutes = Number(match[1]);
  const seconds = Number(match[2]);
  const fraction = match[3] === undefined ? 0 : Number(`0.${match[3]}`);
  return Math.round((minutes * 60 + seconds + fraction) * 1_000);
}
