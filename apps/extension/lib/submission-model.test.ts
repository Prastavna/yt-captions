import { describe, expect, test } from "vite-plus/test";
import { pickSubmission, type LocalSubmission } from "./submission-model";

function submission(
  id: string,
  createdAt: string,
  language = "en",
  videoId = "dQw4w9WgXcQ",
): LocalSubmission {
  return {
    id,
    videoId,
    language,
    title: id,
    segments: [{ start: 0, end: 1_000, text: id }],
    createdAt,
    updatedAt: createdAt,
    status: "pending",
    synced: true,
    authorName: null,
  };
}

const items = [
  submission("old-en", "2026-11-20T10:00:00.000Z"),
  submission("new-en", "2026-11-22T10:00:00.000Z"),
  submission("new-es", "2026-11-21T10:00:00.000Z", "es"),
  submission("other-video", "2026-11-23T10:00:00.000Z", "en", "aaaaaaaaaaa"),
];

describe("pickSubmission", () => {
  test("returns null when the video has no submissions", () => {
    expect(pickSubmission(items, "bbbbbbbbbbb", "en")).toBeNull();
    expect(pickSubmission([], "dQw4w9WgXcQ", null)).toBeNull();
  });

  test("prefers the newest caption in the requested language", () => {
    expect(pickSubmission(items, "dQw4w9WgXcQ", "en")?.id).toBe("new-en");
    expect(pickSubmission(items, "dQw4w9WgXcQ", "es")?.id).toBe("new-es");
  });

  test("falls back to the newest caption of any language", () => {
    expect(pickSubmission(items, "dQw4w9WgXcQ", "fr")?.id).toBe("new-en");
  });

  test("uses the newest caption when no language is preferred", () => {
    expect(pickSubmission(items, "dQw4w9WgXcQ", null)?.id).toBe("new-en");
  });

  test("ignores other videos", () => {
    expect(pickSubmission([items[3]!], "dQw4w9WgXcQ", "en")).toBeNull();
  });
});
