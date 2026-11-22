import { describe, expect, test } from "vite-plus/test";
import type { ApiResult, CaptionDetail } from "@yt-captions/shared";
import { ApiClientError } from "./api-error";
import { isOfflineFailure, submitOrUpdateCaption, type RequestOptions } from "./caption-api";

function detail(id: string, overrides: Partial<CaptionDetail> = {}): CaptionDetail {
  return {
    id,
    videoId: "dQw4w9WgXcQ",
    language: "en",
    title: "Test",
    lineCount: 1,
    durationMs: 1_000,
    upvotes: 0,
    downvotes: 0,
    score: 0,
    reports: 0,
    status: "pending",
    authorId: "author",
    authorName: null,
    createdAt: "2026-11-22T00:00:00.000Z",
    updatedAt: "2026-11-22T00:00:00.000Z",
    myVote: null,
    mine: true,
    segments: [{ start: 0, end: 1_000, text: "Hello" }],
    ...overrides,
  };
}

const input = {
  videoId: "dQw4w9WgXcQ",
  language: "en",
  title: "Test",
  segments: [{ start: 0, end: 1_000, text: "Hello" }],
};

describe("submitOrUpdateCaption", () => {
  test("creates a caption when there is no existing one", async () => {
    const calls: Array<{ path: string; options?: RequestOptions }> = [];
    const request = async <T>(path: string, options?: RequestOptions): Promise<ApiResult<T>> => {
      calls.push({ path, options });
      return { ok: true, data: { caption: detail("new") } as T };
    };

    const result = await submitOrUpdateCaption(request, input);
    expect(result.updated).toBe(false);
    expect(result.caption.id).toBe("new");
    expect(calls.map((call) => `${call.options?.method ?? "GET"} ${call.path}`)).toEqual([
      "POST /v1/captions",
    ]);
  });

  test("updates the author's existing caption after CAPTION_EXISTS", async () => {
    const calls: string[] = [];
    const { segments: _segments, ...existing } = detail("existing");

    const request = async <T>(path: string, options?: RequestOptions): Promise<ApiResult<T>> => {
      calls.push(`${options?.method ?? "GET"} ${path}`);

      if (path === "/v1/captions" && options?.method === "POST") {
        return {
          ok: false,
          error: { code: "CAPTION_EXISTS", error: "Already have one." },
        };
      }
      if (path === "/v1/me/submissions") {
        return { ok: true, data: { captions: [existing] } as T };
      }
      if (path === "/v1/captions/existing") {
        return { ok: true, data: { caption: detail("existing", { title: "Updated" }) } as T };
      }
      throw new Error(`unexpected ${path}`);
    };

    const result = await submitOrUpdateCaption(request, input);
    expect(result.updated).toBe(true);
    expect(result.caption.title).toBe("Updated");
    expect(calls).toEqual([
      "POST /v1/captions",
      "GET /v1/me/submissions",
      "PUT /v1/captions/existing",
    ]);
  });

  test("surfaces non-conflict failures", async () => {
    const request = async <T>(): Promise<ApiResult<T>> => ({
      ok: false,
      error: { code: "RATE_LIMITED", error: "Slow down." },
    });

    await expect(submitOrUpdateCaption(request, input)).rejects.toBeInstanceOf(ApiClientError);
  });
});

describe("isOfflineFailure", () => {
  test("queues only transient failures", () => {
    expect(isOfflineFailure("NETWORK")).toBe(true);
    expect(isOfflineFailure("TIMEOUT")).toBe(true);
    expect(isOfflineFailure("HTTP_503")).toBe(true);
    expect(isOfflineFailure("RATE_LIMITED")).toBe(false);
    expect(isOfflineFailure("INVALID_REQUEST")).toBe(false);
  });
});
