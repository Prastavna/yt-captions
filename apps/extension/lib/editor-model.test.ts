import { describe, expect, test } from "vite-plus/test";
import {
  buildSegments,
  cloneLines,
  closeLine,
  draftProblems,
  formatTime,
  nextUntimedIndex,
  parseLyrics,
  parseTimeInput,
  setLineTime,
  stampStart,
  type Draft,
} from "./editor-model";

const untimed = () => parseLyrics("one\ntwo\nthree");

describe("parseLyrics", () => {
  test("trims, drops blank lines and keeps order", () => {
    expect(parseLyrics("  one \n\n two\r\nthree  \n")).toEqual([
      { text: "one", startMs: null, endMs: null },
      { text: "two", startMs: null, endMs: null },
      { text: "three", startMs: null, endMs: null },
    ]);
  });
});

describe("stampStart", () => {
  test("stamps a line and closes the previous one", () => {
    let lines = untimed();
    lines = stampStart(lines, 0, 1_000);
    lines = stampStart(lines, 1, 3_000);

    expect(lines[0]).toEqual({ text: "one", startMs: 1_000, endMs: 3_000 });
    expect(lines[1]).toEqual({ text: "two", startMs: 3_000, endMs: null });
    expect(lines[2]!.startMs).toBeNull();
  });

  test("re-stamping resets the line end and previous end", () => {
    let lines = untimed();
    lines = stampStart(lines, 0, 1_000);
    lines = stampStart(lines, 1, 3_000);
    lines = stampStart(lines, 0, 800);

    expect(lines[0]).toEqual({ text: "one", startMs: 800, endMs: null });
    expect(lines[1]!.startMs).toBe(3_000);
  });

  test("does not mutate the input", () => {
    const lines = untimed();
    const snapshot = cloneLines(lines);
    stampStart(lines, 0, 1_000);
    expect(lines).toEqual(snapshot);
  });
});

describe("buildSegments", () => {
  test("infers a missing end from the next start", () => {
    let lines = untimed();
    lines = stampStart(lines, 0, 1_000);
    lines = stampStart(lines, 1, 3_000);
    lines = stampStart(lines, 2, 5_000);
    lines = closeLine(lines, 2, 7_000);

    const { segments, incomplete } = buildSegments(lines);
    expect(incomplete).toEqual([]);
    expect(segments).toEqual([
      { start: 1_000, end: 3_000, text: "one" },
      { start: 3_000, end: 5_000, text: "two" },
      { start: 5_000, end: 7_000, text: "three" },
    ]);
  });

  test("reports untimed and unclosed lines", () => {
    let lines = untimed();
    lines = stampStart(lines, 0, 1_000);
    lines = stampStart(lines, 1, 3_000);

    const { segments, incomplete } = buildSegments(lines);
    // "one" is closed by "two"; "two" has no end; "three" was never started.
    expect(segments).toEqual([{ start: 1_000, end: 3_000, text: "one" }]);
    expect(incomplete).toEqual([1, 2]);
  });

  test("ignores zero-length closes", () => {
    let lines = untimed();
    lines = stampStart(lines, 0, 1_000);
    lines = closeLine(lines, 0, 1_000);
    expect(lines[0]!.endMs).toBeNull();
  });
});

describe("setLineTime and nextUntimedIndex", () => {
  test("edits times and finds the next untimed line", () => {
    let lines = untimed();
    lines = stampStart(lines, 0, 1_000);
    lines = setLineTime(lines, 0, "endMs", 2_000);
    expect(lines[0]).toEqual({ text: "one", startMs: 1_000, endMs: 2_000 });
    expect(nextUntimedIndex(lines, 0)).toBe(1);
    expect(nextUntimedIndex(lines, 2)).toBe(2);
  });
});

describe("draftProblems", () => {
  const base = (lines: ReturnType<typeof untimed>): Draft => ({
    videoId: "dQw4w9WgXcQ",
    language: "en",
    title: "",
    lines,
    updatedAt: "2026-01-01T00:00:00.000Z",
  });

  test("flags empty drafts", () => {
    expect(draftProblems(base([]))).toContain("Paste lyrics to get started");
  });

  test("flags missing timings", () => {
    expect(draftProblems(base(untimed()))).toContain("3 lines still need timing");
  });

  test("passes a complete caption", () => {
    let lines = parseLyrics("one\ntwo");
    lines = stampStart(lines, 0, 1_000);
    lines = stampStart(lines, 1, 2_000);
    lines = closeLine(lines, 1, 3_000);
    expect(draftProblems(base(lines))).toEqual([]);
  });

  test("surfaces overlap validation", () => {
    let lines = parseLyrics("one\ntwo");
    lines = stampStart(lines, 0, 1_000);
    lines = stampStart(lines, 1, 2_000);
    lines = closeLine(lines, 1, 4_000);
    // Force the first line to run into the second one.
    lines = setLineTime(lines, 0, "endMs", 3_000);
    expect(draftProblems(base(lines)).join(" ")).toMatch(/overlap|backwards/);
  });
});

describe("time formatting", () => {
  test("formats and parses", () => {
    expect(formatTime(0)).toBe("00:00.00");
    expect(formatTime(65_230)).toBe("01:05.23");
    expect(formatTime(null)).toBe("--:--.--");
    expect(parseTimeInput("01:05.23")).toBe(65_230);
    expect(parseTimeInput("65.23")).toBe(65_230);
    expect(parseTimeInput("bad")).toBeNull();
    expect(parseTimeInput("")).toBeNull();
  });
});
