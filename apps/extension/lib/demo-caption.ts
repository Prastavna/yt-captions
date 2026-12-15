import type { CaptionSegment } from "@yt-captions/shared";

/**
 * Development fixture. Enable with `?ytc-demo=1` on any watch page until the
 * API supplies real captions (Phase 5). Times are in milliseconds.
 */
export const DEMO_CAPTION: readonly CaptionSegment[] = [
  { start: 500, end: 4_000, text: "We're no strangers to love" },
  { start: 4_000, end: 7_500, text: "You know the rules and so do I" },
  { start: 7_500, end: 11_000, text: "A full commitment's what I'm thinking of" },
  { start: 11_000, end: 14_500, text: "You wouldn't get this from any other guy" },
  { start: 14_500, end: 18_000, text: "I just wanna tell you how I'm feeling" },
  { start: 18_000, end: 21_500, text: "Gotta make you understand" },
  { start: 21_500, end: 25_000, text: "Never gonna give you up" },
  { start: 25_000, end: 28_500, text: "Never gonna let you down" },
  { start: 28_500, end: 32_000, text: "Never gonna run around and desert you" },
];

export function isDemoEnabled(search: string): boolean {
  if (!import.meta.env.DEV) return false;
  return new URLSearchParams(search).get("ytc-demo") === "1";
}
