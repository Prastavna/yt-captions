import { describe, expect, test } from "vite-plus/test";
import { getVideoId, preferredCaptionKey } from "../lib/video-id";

describe("getVideoId", () => {
  test("extracts the id from watch URLs", () => {
    expect(getVideoId("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(getVideoId("https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=RD123")).toBe(
      "dQw4w9WgXcQ",
    );
  });

  test("ignores non-watch pages", () => {
    expect(getVideoId("https://www.youtube.com/")).toBeNull();
    expect(getVideoId("https://www.youtube.com/shorts/dQw4w9WgXcQ")).toBeNull();
    expect(getVideoId("https://www.youtube.com/playlist?list=PL123")).toBeNull();
  });

  test("rejects malformed or hostile input", () => {
    expect(getVideoId("not a url")).toBeNull();
    expect(getVideoId("https://evil.example/watch?v=dQw4w9WgXcQ")).toBeNull();
    expect(getVideoId("https://www.youtube.com/watch?v=short")).toBeNull();
  });
});

test("preferredCaptionKey is stable", () => {
  expect(preferredCaptionKey("dQw4w9WgXcQ", "en")).toBe("dQw4w9WgXcQ:en");
});
