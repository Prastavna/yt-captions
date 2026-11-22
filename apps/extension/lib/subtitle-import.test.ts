import { describe, expect, test } from "vite-plus/test";
import { LIMITS, type SubtitleCue } from "@yt-captions/shared";
import { cuesToLines, importSubtitles } from "./subtitle-import";

function cue(startMs: number, endMs: number, text: string): SubtitleCue {
  return { startMs, endMs, text };
}

describe("cuesToLines", () => {
  test("turns cues into timed draft lines", () => {
    const { lines, dropped, notes } = cuesToLines([
      cue(1_000, 3_000, "one"),
      cue(3_000, 5_000, "two"),
    ]);

    expect(lines).toEqual([
      { text: "one", startMs: 1_000, endMs: 3_000 },
      { text: "two", startMs: 3_000, endMs: 5_000 },
    ]);
    expect(dropped).toBe(0);
    expect(notes).toEqual([]);
  });

  test("sorts cues by start time", () => {
    const { lines } = cuesToLines([cue(5_000, 6_000, "second"), cue(1_000, 2_000, "first")]);
    expect(lines.map((line) => line.text)).toEqual(["first", "second"]);
  });

  test("trims the earlier cue when cues overlap", () => {
    const { lines, notes } = cuesToLines([cue(1_000, 5_000, "long"), cue(4_000, 6_000, "next")]);

    expect(lines).toEqual([
      { text: "long", startMs: 1_000, endMs: 4_000 },
      { text: "next", startMs: 4_000, endMs: 6_000 },
    ]);
    expect(notes).toContain("Overlapping cues were trimmed.");
  });

  test("drops the earlier cue when trimming would make it too short", () => {
    const { lines, dropped } = cuesToLines([cue(1_000, 1_500, "tiny"), cue(1_200, 4_000, "kept")]);

    expect(lines).toEqual([{ text: "kept", startMs: 1_200, endMs: 4_000 }]);
    expect(dropped).toBe(1);
  });

  test("drops cues shorter than the minimum", () => {
    const { lines, dropped } = cuesToLines([cue(1_000, 1_100, "blink"), cue(2_000, 4_000, "ok")]);
    expect(lines.map((line) => line.text)).toEqual(["ok"]);
    expect(dropped).toBe(1);
  });

  test("truncates cue text beyond the line limit", () => {
    const { lines, notes } = cuesToLines([cue(1_000, 3_000, "x".repeat(600))]);
    expect(lines[0]!.text).toHaveLength(LIMITS.maxLineChars);
    expect(notes.join(" ")).toMatch(/characters/);
  });

  test("caps the number of lines", () => {
    const cues = Array.from({ length: LIMITS.maxSegments + 5 }, (_, index) =>
      cue(index * 1_000, index * 1_000 + 900, `line ${index}`),
    );
    const { lines, dropped } = cuesToLines(cues);
    expect(lines).toHaveLength(LIMITS.maxSegments);
    expect(dropped).toBe(5);
  });
});

describe("importSubtitles", () => {
  test("imports an SRT file", () => {
    const outcome = importSubtitles(
      "1\n00:00:01,000 --> 00:00:03,000\nHello\n\n2\n00:00:03,000 --> 00:00:05,000\nWorld\n",
    );

    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.result.format).toBe("srt");
    expect(outcome.result.lines).toHaveLength(2);
    expect(outcome.result.total).toBe(2);
    expect(outcome.result.dropped).toBe(0);
  });

  test("imports WebVTT", () => {
    const outcome = importSubtitles(
      "WEBVTT\n\n00:01.000 --> 00:02.500\nhello\n\n00:03.000 --> 00:04.000\nworld\n",
    );
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.result.format).toBe("vtt");
    expect(outcome.result.lines[0]).toEqual({ text: "hello", startMs: 1_000, endMs: 2_500 });
  });

  test("reports unreadable files", () => {
    const outcome = importSubtitles("just some notes");
    expect(outcome).toEqual({ ok: false, error: "No timed cues found in that file." });
  });

  test("reports cue-level issues in the notes", () => {
    const outcome = importSubtitles(
      "1\n00:00:05,000 --> 00:00:04,000\nbackwards\n\n2\n00:00:06,000 --> 00:00:08,000\nkept\n",
    );
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.result.lines).toHaveLength(1);
    expect(outcome.result.total).toBe(2);
    expect(outcome.result.notes.join(" ")).toMatch(/Cue 1 skipped/);
  });

  test("rejects files where every cue is unusable", () => {
    const outcome = importSubtitles("1\n00:00:01,000 --> 00:00:01,100\nblink\n");
    expect(outcome).toEqual({ ok: false, error: "Every cue in that file was too short to use." });
  });
});
