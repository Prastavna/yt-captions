import { describe, expect, test } from "vite-plus/test";
import {
  canonicalSegments,
  captionInputSchema,
  computeScore,
  findSegmentProblems,
  hashSegments,
  LIMITS,
  type CaptionSegment,
} from "./caption";

function segment(start: number, end: number, text: string): CaptionSegment {
  return { start, end, text };
}

const validCaption = {
  videoId: "dQw4w9WgXcQ",
  language: "en",
  segments: [segment(0, 2_000, "Hello"), segment(2_000, 4_500, "World")],
};

describe("captionInputSchema", () => {
  test("accepts a valid caption", () => {
    expect(captionInputSchema.safeParse(validCaption).success).toBe(true);
  });

  test("rejects an invalid video id", () => {
    const result = captionInputSchema.safeParse({
      ...validCaption,
      videoId: "nope",
    });
    expect(result.success).toBe(false);
  });

  test("rejects overlapping lines", () => {
    const result = captionInputSchema.safeParse({
      ...validCaption,
      segments: [segment(0, 3_000, "a"), segment(2_000, 5_000, "b")],
    });
    expect(result.success).toBe(false);
  });

  test("rejects lines shorter than the minimum", () => {
    const result = captionInputSchema.safeParse({
      ...validCaption,
      segments: [segment(0, 100, "too fast")],
    });
    expect(result.success).toBe(false);
  });

  test("rejects empty text", () => {
    const result = captionInputSchema.safeParse({
      ...validCaption,
      segments: [segment(0, 1_000, "   ")],
    });
    expect(result.success).toBe(false);
  });

  test("accepts a caption whose chorus repeats", () => {
    const chorus = [
      "Never gonna give you up",
      "Never gonna let you down",
      "Never gonna run around and desert you",
      "Never gonna make you cry",
      "Never gonna say goodbye",
      "Never gonna tell a lie and hurt you",
    ];
    const segments = [...chorus, ...chorus, ...chorus].map((text, index) =>
      segment(index * 1_000, index * 1_000 + 900, text),
    );

    const result = captionInputSchema.safeParse({ ...validCaption, segments });
    expect(result.success).toBe(true);
  });

  test("rejects oversized payloads", () => {
    const text = "x".repeat(LIMITS.maxLineChars);
    const segments = Array.from({ length: LIMITS.maxSegments }, (_, index) =>
      segment(index * 1_000, index * 1_000 + 900, `${index}${text}`),
    );
    const result = captionInputSchema.safeParse({ ...validCaption, segments });
    expect(result.success).toBe(false);
  });
});

describe("findSegmentProblems", () => {
  test("reports non-monotonic starts", () => {
    const problems = findSegmentProblems([segment(5_000, 6_000, "a"), segment(4_000, 7_000, "b")]);
    expect(problems.map((problem) => problem.message)).toContain(
      "line starts must not go backwards",
    );
  });

  test("accepts gaps between lines", () => {
    expect(findSegmentProblems([segment(0, 1_000, "a"), segment(9_000, 10_000, "b")])).toEqual([]);
  });
});

describe("duplicate detection", () => {
  test("canonical form ignores case and whitespace", async () => {
    const a = [segment(0, 1_000, "  Hello   World ")];
    const b = [segment(0, 1_000, "hello world")];
    expect(canonicalSegments(a)).toBe(canonicalSegments(b));
    expect(await hashSegments(a)).toBe(await hashSegments(b));
  });

  test("different timings produce different hashes", async () => {
    expect(await hashSegments([segment(0, 1_000, "x")])).not.toBe(
      await hashSegments([segment(0, 2_000, "x")]),
    );
  });
});

test("computeScore is net votes", () => {
  expect(computeScore(10, 3)).toBe(7);
  expect(computeScore(0, 5)).toBe(-5);
});
