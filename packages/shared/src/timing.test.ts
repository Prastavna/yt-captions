import { describe, expect, test } from "vite-plus/test";
import type { CaptionSegment } from "./caption";
import { activeSegmentAt, findActiveSegment } from "./timing";

const segments: CaptionSegment[] = [
  { start: 1_000, end: 3_000, text: "first" },
  { start: 4_000, end: 6_000, text: "second" },
  { start: 7_000, end: 9_000, text: "third" },
];

describe("findActiveSegment", () => {
  test("returns null before the first line", () => {
    expect(findActiveSegment(segments, 0)).toBeNull();
    expect(findActiveSegment([], 5_000)).toBeNull();
  });

  test("returns the line inside its window", () => {
    expect(findActiveSegment(segments, 1_000)?.text).toBe("first");
    expect(findActiveSegment(segments, 2_999)?.text).toBe("first");
  });

  test("treats the end as exclusive", () => {
    expect(findActiveSegment(segments, 3_000)).toBeNull();
  });

  test("returns null in gaps", () => {
    expect(findActiveSegment(segments, 3_500)).toBeNull();
  });

  test("finds later lines", () => {
    expect(findActiveSegment(segments, 7_500)?.text).toBe("third");
  });

  test("returns null after the last line", () => {
    expect(findActiveSegment(segments, 20_000)).toBeNull();
  });
});

describe("activeSegmentAt", () => {
  test("positive offset delays captions", () => {
    expect(activeSegmentAt(segments, 1_000, 0)?.text).toBe("first");
    expect(activeSegmentAt(segments, 1_000, 50)).toBeNull();
    expect(activeSegmentAt(segments, 1_050, 50)?.text).toBe("first");
  });

  test("negative offset advances captions", () => {
    expect(activeSegmentAt(segments, 900, -50)).toBeNull();
    expect(activeSegmentAt(segments, 950, -50)?.text).toBe("first");
  });
});
