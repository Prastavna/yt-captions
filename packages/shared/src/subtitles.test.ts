import { describe, expect, test } from "vite-plus/test";
import {
  cleanCueText,
  isSubtitleFile,
  MAX_SUBTITLE_SOURCE_CHARS,
  parseSubtitles,
} from "./subtitles";

describe("parseSubtitles", () => {
  test("parses a BOM + CRLF SRT file with sequence numbers", () => {
    const result = parseSubtitles(
      "\uFEFF1\r\n00:00:01,000 --> 00:00:04,000\r\nHello\r\n\r\n2\r\n00:00:04,500 --> 00:00:07,250\r\nWorld\r\n\r\n",
    );

    expect(result.format).toBe("srt");
    expect(result.issues).toEqual([]);
    expect(result.cues).toEqual([
      { startMs: 1_000, endMs: 4_000, text: "Hello" },
      { startMs: 4_500, endMs: 7_250, text: "World" },
    ]);
  });

  test("joins multi-line cue text and strips markup", () => {
    const result = parseSubtitles(
      '1\n00:00:01,000 --> 00:00:03,000\n<i>We\'re no</i>\n<font color="#fff">strangers to love</font>\n',
    );

    expect(result.cues).toEqual([
      { startMs: 1_000, endMs: 3_000, text: "We're no strangers to love" },
    ]);
  });

  test("parses WebVTT with cue settings and hour-less timestamps", () => {
    const result = parseSubtitles(
      "WEBVTT\n\nNOTE a comment\n\n00:01.000 --> 00:04.500 align:start position:10%\n<v Singer>Never gonna give you up</v>\n\n00:05.000 --> 00:08.000\nNever gonna let you down\n",
    );

    expect(result.format).toBe("vtt");
    expect(result.issues).toEqual([]);
    expect(result.cues).toEqual([
      { startMs: 1_000, endMs: 4_500, text: "Never gonna give you up" },
      { startMs: 5_000, endMs: 8_000, text: "Never gonna let you down" },
    ]);
  });

  test("accepts hour-style timestamps in VTT and vice versa", () => {
    const result = parseSubtitles("WEBVTT\n\n00:00:01.500 --> 00:00:02.000\nhours\n");
    expect(result.cues).toEqual([{ startMs: 1_500, endMs: 2_000, text: "hours" }]);
  });

  test("tolerates missing sequence numbers and missing blank lines", () => {
    const result = parseSubtitles(
      "00:00:01,000 --> 00:00:02,000\nfirst\n00:00:02,000 --> 00:00:03,000\nsecond\n",
    );
    expect(result.cues.map((cue) => cue.text)).toEqual(["first", "second"]);
  });

  test("reports broken cues without dropping the file", () => {
    const result = parseSubtitles(
      "1\n00:00:05,000 --> 00:00:04,000\nbackwards\n\n2\n00:00:06,000 --> 00:00:07,000\n\n3\n00:00:08,000 --> 00:00:09,000\nkept\n",
    );

    expect(result.cues).toEqual([{ startMs: 8_000, endMs: 9_000, text: "kept" }]);
    expect(result.issues).toEqual([
      { cue: 1, reason: "end time must be after start time" },
      { cue: 2, reason: "cue has no text" },
    ]);
  });

  test("ignores text before the first timing line", () => {
    const result = parseSubtitles("some header\n\n00:00:01,000 --> 00:00:02,000\nok\n");
    expect(result.cues).toHaveLength(1);
  });

  test("returns an empty result for junk input", () => {
    expect(parseSubtitles("not a subtitle file")).toEqual({
      format: "srt",
      cues: [],
      issues: [],
    });
    expect(parseSubtitles("").cues).toEqual([]);
  });
});

describe("cleanCueText", () => {
  test("flattens tags, entities and whitespace", () => {
    expect(cleanCueText("  a &amp; b\n{\\an8}<b>c</b>  ")).toBe("a & b c");
    expect(cleanCueText("<00:00:01.000>hi")).toBe("hi");
    expect(cleanCueText("1 < 2 and 3 > 2")).toBe("1 < 2 and 3 > 2");
  });

  test("handles long unmatched delimiters without quadratic rescans", () => {
    const input = "<a".repeat(50_000);
    expect(cleanCueText(input)).toBe(input.trim());
  });
});

test("parseSubtitles rejects oversized sources before parsing", () => {
  expect(() => parseSubtitles("x".repeat(MAX_SUBTITLE_SOURCE_CHARS + 1))).toThrow(/too large/);
});

test("parseSubtitles caps raw cue text before cleaning", () => {
  const result = parseSubtitles(`00:00:01,000 --> 00:00:03,000\n${"<i>a</i>".repeat(5_000)}\n`);
  expect(result.cues).toHaveLength(1);
  expect(result.cues[0]!.text.length).toBeLessThanOrEqual(2_000);
});

test("isSubtitleFile only accepts srt and vtt", () => {
  expect(isSubtitleFile("lyrics.srt")).toBe(true);
  expect(isSubtitleFile("LYRICS.VTT")).toBe(true);
  expect(isSubtitleFile("lyrics.ass")).toBe(false);
  expect(isSubtitleFile("lyrics")).toBe(false);
});
