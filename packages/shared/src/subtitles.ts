import { LIMITS } from "./caption";

export type SubtitleFormat = "srt" | "vtt";

export interface SubtitleCue {
  startMs: number;
  endMs: number;
  /** Cue text flattened to a single line, tags and styling removed. */
  text: string;
}

export interface SubtitleCueIssue {
  /** 1-based cue number in the file (counting only cues with a timing line). */
  cue: number;
  reason: string;
}

export interface SubtitleParseResult {
  format: SubtitleFormat;
  cues: SubtitleCue[];
  issues: SubtitleCueIssue[];
}

/**
 * One timestamp: `hh:mm:ss,mmm` (SRT), `mm:ss.mmm` (VTT) or the SRT-style
 * `hh:mm:ss.mmm` variant some tools emit. Captured as (h, m, s, fraction).
 */
const TIMESTAMP = String.raw`(?:(\d{1,3}):)?(\d{1,2}):(\d{2})[.,](\d{1,3})`;

/** `start --> end` plus optional trailing cue settings (VTT). */
const TIMING_LINE = new RegExp(String.raw`^\s*${TIMESTAMP}\s*-->\s*${TIMESTAMP}(?:\s+\S.*)?\s*$`);

function timestampToMs(
  hours: string | undefined,
  minutes: string,
  seconds: string,
  fraction: string,
): number {
  const millis = Number(fraction.padEnd(3, "0").slice(0, 3));
  const totalSeconds =
    (hours === undefined ? 0 : Number(hours) * 3_600) + Number(minutes) * 60 + Number(seconds);
  return totalSeconds * 1_000 + millis;
}

const KARAOKE_CHAR = /[\d:.,]/;
const MAX_CUE_RAW_CHARS = LIMITS.maxLineChars * 4;
export const MAX_SUBTITLE_SOURCE_CHARS = LIMITS.maxPayloadBytes;

function isAsciiLetter(value: string | undefined): boolean {
  return value !== undefined && /[a-zA-Z]/.test(value);
}

/** Removes caption markup in one linear pass without quadratic regex rescans. */
function stripCueMarkup(raw: string): string {
  let output = "";
  let index = 0;

  while (index < raw.length) {
    const char = raw[index]!;

    if (char === "<") {
      const next = raw[index + 1];
      if (isAsciiLetter(next) || (next === "/" && isAsciiLetter(raw[index + 2]))) {
        const close = raw.indexOf(">", index + 2);
        if (close === -1) {
          output += raw.slice(index);
          break;
        }
        output += " ";
        index = close + 1;
        continue;
      }
      if (next !== undefined && KARAOKE_CHAR.test(next)) {
        let scan = index + 1;
        let valid = true;
        while (scan < raw.length && raw[scan] !== ">") {
          if (!KARAOKE_CHAR.test(raw[scan]!)) {
            valid = false;
            break;
          }
          scan += 1;
        }
        if (valid && raw[scan] === ">") {
          output += " ";
          index = scan + 1;
          continue;
        }
      }
    } else if (char === "{" && raw[index + 1] === "\\") {
      const close = raw.indexOf("}", index + 2);
      if (close === -1) {
        output += raw.slice(index);
        break;
      }
      output += " ";
      index = close + 1;
      continue;
    }

    output += char;
    index += 1;
  }

  return output;
}

/**
 * Flattens cue markup into plain text. Captions are rendered as single lines,
 * so line breaks inside a cue become spaces.
 */
export function cleanCueText(raw: string): string {
  return stripCueMarkup(raw)
    .replace(/&nbsp;/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Parses SRT and WebVTT text. Structural problems are reported per cue instead
 * of failing the whole file, because real-world exports are rarely perfect and
 * losing one cue beats losing the file.
 *
 * This is deliberately lenient about the things exporters get wrong: missing
 * sequence numbers, missing blank lines between cues, BOMs, CRLF, and `.`/`,`
 * as the millisecond separator.
 */
export function parseSubtitles(source: string): SubtitleParseResult {
  if (source.length > MAX_SUBTITLE_SOURCE_CHARS) {
    throw new Error("Subtitle source is too large.");
  }
  const text = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const format: SubtitleFormat = /^WEBVTT\b/.test(text.trimStart()) ? "vtt" : "srt";

  const lines = text.split("\n");
  const cues: SubtitleCue[] = [];
  const issues: SubtitleCueIssue[] = [];
  let cueNumber = 0;
  let index = 0;

  while (index < lines.length) {
    const timing = TIMING_LINE.exec(lines[index] ?? "");
    if (timing === null) {
      index += 1;
      continue;
    }

    cueNumber += 1;
    const startMs = timestampToMs(timing[1], timing[2]!, timing[3]!, timing[4]!);
    const endMs = timestampToMs(timing[5], timing[6]!, timing[7]!, timing[8]!);
    index += 1;

    const textLines: string[] = [];
    while (index < lines.length) {
      const current = lines[index]!;
      if (current.trim() === "") {
        index += 1;
        break;
      }
      // Tolerate missing blank lines between cues.
      if (TIMING_LINE.test(current)) break;
      textLines.push(current);
      index += 1;
    }

    const rawCueText = textLines.join(" ").slice(0, MAX_CUE_RAW_CHARS);
    const cueText = cleanCueText(rawCueText);
    if (cueText === "") {
      issues.push({ cue: cueNumber, reason: "cue has no text" });
      continue;
    }
    if (endMs <= startMs) {
      issues.push({ cue: cueNumber, reason: "end time must be after start time" });
      continue;
    }
    if (endMs - startMs > LIMITS.maxDurationMs) {
      issues.push({ cue: cueNumber, reason: "cue is longer than the caption limit" });
      continue;
    }

    cues.push({ startMs, endMs, text: cueText });
  }

  return { format, cues, issues };
}

/** True when the file name has a supported subtitle extension. */
export function isSubtitleFile(name: string): boolean {
  return /\.(srt|vtt)$/i.test(name);
}
