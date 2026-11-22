import type { ApiResult } from "@yt-captions/shared";
import { handleApiMessage } from "./api-client";
import { submitOrUpdateCaption, type RequestOptions, type Requester } from "./caption-api";
import { listUnsynced, replaceSubmission } from "./submissions";

const request: Requester = <T>(path: string, options: RequestOptions = {}) =>
  handleApiMessage({
    type: "ytc:api",
    path,
    method: options.method ?? "GET",
    body: options.body,
  }) as Promise<ApiResult<T>>;

interface SyncResult {
  synced: number;
  failed: number;
}

/**
 * Pushes submissions queued while offline. Called on browser start and from
 * the popup's "Sync now" action. A failed row stays queued for next time.
 */
export async function syncPendingSubmissions(): Promise<SyncResult> {
  const pending = await listUnsynced();
  let synced = 0;
  let failed = 0;

  for (const item of pending) {
    try {
      const { caption } = await submitOrUpdateCaption(request, {
        videoId: item.videoId,
        language: item.language,
        title: item.title,
        segments: item.segments,
      });

      // If the server already has this exact payload, keep the server row.
      await replaceSubmission(item.id, caption);
      synced += 1;
    } catch {
      failed += 1;
    }
  }

  return { synced, failed };
}
