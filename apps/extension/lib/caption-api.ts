import type { ApiResult, CaptionDetail, CaptionSummary } from "@yt-captions/shared";
import { ApiClientError } from "./api-error";
import type { NewSubmission } from "./submissions";

export interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  body?: unknown;
}

export type Requester = <T>(path: string, options?: RequestOptions) => Promise<ApiResult<T>>;

interface CaptionResponse {
  caption: CaptionDetail;
}

interface CaptionsResponse {
  captions: CaptionSummary[];
}

function unwrap<T>(result: ApiResult<T>): T {
  if (!result.ok) throw new ApiClientError(result.error.code, result.error.error);
  return result.data;
}

async function findOwnCaption(
  request: Requester,
  videoId: string,
  language: string,
): Promise<CaptionSummary | null> {
  const { captions } = unwrap(await request<CaptionsResponse>("/v1/me/submissions"));
  return (
    captions.find((caption) => caption.videoId === videoId && caption.language === language) ?? null
  );
}

/**
 * Creates a caption, or updates this user's existing caption for the same
 * video+language when the server reports `CAPTION_EXISTS`. One caption per
 * author/video/language is a database invariant.
 */
export async function submitOrUpdateCaption(
  request: Requester,
  input: NewSubmission,
): Promise<{ caption: CaptionDetail; updated: boolean }> {
  const body = {
    videoId: input.videoId,
    language: input.language,
    title: input.title.trim() === "" ? undefined : input.title.trim(),
    segments: input.segments,
  };

  let result = await request<CaptionResponse>("/v1/captions", { method: "POST", body });

  if (!result.ok && result.error.code === "CAPTION_EXISTS") {
    const existing = await findOwnCaption(request, input.videoId, input.language);
    if (existing === null) throw new ApiClientError(result.error.code, result.error.error);

    result = await request<CaptionResponse>(`/v1/captions/${existing.id}`, {
      method: "PUT",
      body: { title: body.title, segments: body.segments },
    });
    return { caption: unwrap(result).caption, updated: true };
  }

  return { caption: unwrap(result).caption, updated: false };
}

/** Failures that are worth queueing and retrying instead of surfacing. */
export function isOfflineFailure(code: string): boolean {
  return (
    code === "NETWORK" ||
    code === "TIMEOUT" ||
    code === "NO_BACKGROUND" ||
    code === "HTTP_500" ||
    code === "HTTP_502" ||
    code === "HTTP_503" ||
    code === "HTTP_504"
  );
}
