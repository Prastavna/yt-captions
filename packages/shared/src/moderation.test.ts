import { describe, expect, test } from "vite-plus/test";
import type { CaptionSegment } from "./caption";
import { FILLER_LIMITS, looksLikeFiller, repetitionStats } from "./moderation";

function segment(index: number, text: string): CaptionSegment {
  return { start: index * 1_000, end: index * 1_000 + 900, text };
}

const CHORUS = [
  "Never gonna give you up",
  "Never gonna let you down",
  "Never gonna run around and desert you",
  "Never gonna make you cry",
  "Never gonna say goodbye",
  "Never gonna tell a lie and hurt you",
];

/** A normal song: verses plus the chorus three times. */
function songWithChorus(): CaptionSegment[] {
  const lines = [
    "We're no strangers to love",
    "You know the rules and so do I",
    "A full commitment's what I'm thinking of",
    "You wouldn't get this from any other guy",
    "I just wanna tell you how I'm feeling",
    "Gotta make you understand",
    ...CHORUS,
    "We've known each other for so long",
    "Your heart's been aching but you're too shy to say it",
    "Inside we both know what's been going on",
    "We know the game and we're gonna play it",
    ...CHORUS,
    "And if you ask me how I'm feeling",
    "Don't tell me you're too blind to see",
    ...CHORUS,
  ];
  return lines.map((text, index) => segment(index, text));
}

describe("repetitionStats", () => {
  test("counts distinct lines and repeats", () => {
    const stats = repetitionStats([
      segment(0, "a"),
      segment(1, "a"),
      segment(2, "b"),
      segment(3, "A "),
    ]);

    expect(stats.lines).toBe(4);
    expect(stats.uniqueLines).toBe(2);
    expect(stats.repeatedShare).toBe(0.75);
    expect(stats.longestRun).toBe(2);
  });

  test("handles an empty caption", () => {
    expect(repetitionStats([])).toEqual({
      lines: 0,
      uniqueLines: 0,
      repeatedShare: 0,
      longestRun: 0,
    });
  });

  test("a chorus-heavy song has a high repeated share", () => {
    const stats = repetitionStats(songWithChorus());
    expect(stats.lines).toBe(30);
    expect(stats.uniqueLines).toBe(18);
    expect(stats.repeatedShare).toBeGreaterThan(0.4);
  });
});

describe("looksLikeFiller", () => {
  test("does not flag a normal song with a repeated chorus", () => {
    expect(looksLikeFiller(songWithChorus())).toBe(false);
  });

  test("flags a long caption built from a few phrases", () => {
    const lines = Array.from({ length: 200 }, (_, index) => segment(index, "la la la"));
    expect(looksLikeFiller(lines)).toBe(true);
  });

  test("ignores short captions", () => {
    const lines = Array.from({ length: FILLER_LIMITS.minLines - 1 }, (_, index) =>
      segment(index, "la la la"),
    );
    expect(looksLikeFiller(lines)).toBe(false);
  });

  test("keeps a chant with a few lines but many verses", () => {
    const lines = Array.from({ length: 24 }, (_, index) =>
      segment(index, index % 3 === 0 ? `verse ${index}` : "hey"),
    );
    expect(repetitionStats(lines).uniqueLines).toBeGreaterThan(FILLER_LIMITS.maxUniqueLines);
    expect(looksLikeFiller(lines)).toBe(false);
  });
});
