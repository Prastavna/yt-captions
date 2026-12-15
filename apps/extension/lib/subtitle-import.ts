import {
  LIMITS,
  parseSubtitles,
  payloadBytes,
  type CaptionSegment,
  type SubtitleCue,
  type SubtitleFormat,
} from "@yt-captions/shared";
import type { DraftLine } from "./editor-model";

export interface CueConversion {
  lines: DraftLine[];
  dropped: number;
  notes: string[];
}

export interface SubtitleImport {
  format: SubtitleFormat;
  lines: DraftLine[];
  /** Cues the file offered, including ones that were dropped. */
  total: number;
  dropped: number;
  notes: string[];
}

export type SubtitleImportOutcome =
  | { ok: true; result: SubtitleImport }
  | { ok: false; error: string };

/**
 * Converts parsed cues into draft lines, repairing the things subtitle files
 * commonly get wrong: overlapping cues (the earlier one is trimmed) and cues
 * too short to satisfy the caption schema (dropped). Everything repaired is
 * reported, never silent.
 */
export function cuesToLines(cues: readonly SubtitleCue[]): CueConversion {
  const sorted = [...cues].sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
  const lines: DraftLine[] = [];
  const notes: string[] = [];
  let dropped = 0;
  let overlaps = 0;
  let truncated = 0;

  for (const cue of sorted) {
    if (lines.length >= LIMITS.maxSegments) {
      dropped += 1;
      continue;
    }
    if (cue.endMs - cue.startMs < LIMITS.minSegmentMs) {
      dropped += 1;
      continue;
    }

    while (lines.length > 0) {
      const previous = lines[lines.length - 1]!;
      const previousEnd = previous.endMs ?? 0;
      if (cue.startMs >= previousEnd) break;

      overlaps += 1;
      if (cue.startMs - (previous.startMs ?? 0) < LIMITS.minSegmentMs) {
        lines.pop();
        dropped += 1;
        continue;
      }
      previous.endMs = cue.startMs;
      break;
    }

    let text = cue.text;
    if (text.length > LIMITS.maxLineChars) {
      text = text.slice(0, LIMITS.maxLineChars).trimEnd();
      truncated += 1;
    }

    lines.push({ text, startMs: cue.startMs, endMs: cue.endMs });
  }

  if (overlaps > 0) notes.push("Overlapping cues were trimmed.");
  if (truncated > 0) {
    notes.push(`Long cues were cut to ${LIMITS.maxLineChars} characters.`);
  }
  if (dropped > 0) {
    notes.push("Cues too short (or beyond the line limit) were dropped.");
  }

  return { lines, dropped, notes };
}

/** Parses a subtitle file and prepares it to replace the current draft. */
export function importSubtitles(source: string): SubtitleImportOutcome {
  let parsed;
  try {
    parsed = parseSubtitles(source);
  } catch {
    return {
      ok: false,
      error: `That file is larger than the ${Math.round(LIMITS.maxPayloadBytes / 1024)} KB limit.`,
    };
  }

  if (parsed.cues.length === 0) {
    const firstIssue = parsed.issues[0];
    return {
      ok: false,
      error:
        firstIssue === undefined
          ? "No timed cues found in that file."
          : `No usable cues found (cue ${firstIssue.cue}: ${firstIssue.reason}).`,
    };
  }

  const { lines, dropped, notes } = cuesToLines(parsed.cues);
  if (lines.length === 0) {
    return { ok: false, error: "Every cue in that file was too short to use." };
  }

  const segments: CaptionSegment[] = lines.map((line) => ({
    start: line.startMs ?? 0,
    end: line.endMs ?? 0,
    text: line.text,
  }));
  if (payloadBytes(segments) > LIMITS.maxPayloadBytes) {
    return {
      ok: false,
      error: `That file is larger than the ${Math.round(LIMITS.maxPayloadBytes / 1024)} KB caption limit.`,
    };
  }

  for (const issue of parsed.issues.slice(0, 3)) {
    notes.unshift(`Cue ${issue.cue} skipped: ${issue.reason}.`);
  }
  if (parsed.issues.length > 3) {
    notes.push(`${parsed.issues.length - 3} more cues could not be read.`);
  }

  return {
    ok: true,
    result: {
      format: parsed.format,
      lines,
      total: parsed.cues.length + parsed.issues.length,
      dropped,
      notes,
    },
  };
}

/**
 * Reads a subtitle file as text, tolerating the encodings real exports use:
 * UTF-8 (with or without BOM), UTF-16 with a BOM, and Windows-1252.
 */
export async function readSubtitleFile(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}
