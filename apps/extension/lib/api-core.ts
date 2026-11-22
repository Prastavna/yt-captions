import { storage } from "wxt/utils/storage";
import type { ApiErrorBody, ApiResult } from "@yt-captions/shared";

const CACHE_TTL_MS = 5 * 60 * 1_000;
const CACHE_LIMIT = 60;
const TIMEOUT_MS = 8_000;
const RETRIES = 2;

interface CacheEntry {
  at: number;
  data: unknown;
}

const cacheStorage = storage.defineItem<Record<string, CacheEntry>>("local:apiCache", {
  fallback: {},
});

function failure(code: string, error: string): ApiResult<never> {
  return { ok: false, error: { code, error } satisfies ApiErrorBody };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function readCache(key: string): Promise<CacheEntry | null> {
  const all = await cacheStorage.getValue();
  return all[key] ?? null;
}

async function writeCache(key: string, data: unknown): Promise<void> {
  const all = { ...(await cacheStorage.getValue()) };
  all[key] = { at: Date.now(), data };

  const entries = Object.entries(all);
  if (entries.length > CACHE_LIMIT) {
    entries
      .sort(([, a], [, b]) => a.at - b.at)
      .slice(0, entries.length - CACHE_LIMIT)
      .forEach(([oldKey]) => delete all[oldKey]);
  }
  await cacheStorage.setValue(all);
}

export async function clearApiCache(): Promise<void> {
  await cacheStorage.setValue({});
}

async function fetchOnce(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function retryable(status: number): boolean {
  return status === 429 || status >= 500;
}

async function parseResponse<T>(response: Response): Promise<ApiResult<T>> {
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return failure(
      `HTTP_${response.status}`,
      `The server returned ${response.status} with no JSON body.`,
    );
  }

  if (!response.ok) {
    const body = payload as Partial<ApiErrorBody>;
    return failure(body.code ?? `HTTP_${response.status}`, body.error ?? "Request failed.");
  }

  return { ok: true, data: payload as T };
}

/**
 * Performs an API request from the background worker: identity headers,
 * timeouts, safe GET retries, and a persisted 5-minute cache with stale
 * fallback when the network is unavailable.
 */
export async function requestApi<T>(
  url: string,
  init: RequestInit & { cacheKey?: string; method: string },
): Promise<ApiResult<T>> {
  const method = init.method.toUpperCase();
  const isRead = method === "GET";
  const cacheKey = init.cacheKey ?? (isRead ? url : undefined);

  if (isRead && cacheKey !== undefined) {
    const cached = await readCache(cacheKey);
    if (cached !== null && Date.now() - cached.at < CACHE_TTL_MS) {
      return { ok: true, data: cached.data as T };
    }
  }

  let lastFailure: ApiResult<never> = failure("NETWORK", "Could not reach the server.");

  for (let attempt = 0; attempt <= (isRead ? RETRIES : 0); attempt += 1) {
    if (attempt > 0) await sleep(250 * 2 ** (attempt - 1));

    let response: Response;
    try {
      response = await fetchOnce(url, init);
    } catch (error) {
      lastFailure =
        error instanceof DOMException && error.name === "AbortError"
          ? failure("TIMEOUT", "The server took too long to respond.")
          : failure("NETWORK", "Could not reach the server.");
      continue;
    }

    if (isRead && retryable(response.status) && attempt < RETRIES) {
      lastFailure = failure(`HTTP_${response.status}`, "The server is busy. Retrying…");
      continue;
    }

    const parsed = await parseResponse<T>(response);
    if (parsed.ok) {
      if (isRead && cacheKey !== undefined) await writeCache(cacheKey, parsed.data);
      return parsed;
    }

    if (!isRead) await clearApiCache();
    lastFailure = parsed;
    if (!isRead || !retryable(response.status)) break;
  }

  if (isRead && cacheKey !== undefined) {
    const stale = await readCache(cacheKey);
    if (stale !== null) {
      return { ok: true, data: stale.data as T, stale: true };
    }
  }

  return lastFailure;
}
