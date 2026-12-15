import { storage } from "wxt/utils/storage";
import type { ApiErrorBody, ApiResult } from "@yt-captions/shared";

const CACHE_TTL_MS = 5 * 60 * 1_000;
const STALE_MAX_AGE_MS = 24 * 60 * 60 * 1_000;
const MAX_RESPONSE_BYTES = 1024 * 1024;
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

function retryable(status: number): boolean {
  return status === 429 || status >= 500;
}

async function readBodyLimited(
  response: Response,
  signal: AbortSignal,
): Promise<{ ok: true; text: string } | { ok: false; result: ApiResult<never> }> {
  const declared = response.headers.get("content-length");
  if (declared !== null) {
    const length = Number(declared);
    if (Number.isFinite(length) && length > MAX_RESPONSE_BYTES) {
      await response.body?.cancel().catch(() => undefined);
      return {
        ok: false,
        result: failure("RESPONSE_TOO_LARGE", "The server response is too large."),
      };
    }
  }

  const body = response.body;
  if (body === null) return { ok: true, text: "" };

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        return {
          ok: false,
          result: failure("RESPONSE_TOO_LARGE", "The server response is too large."),
        };
      }
      chunks.push(value);
    }
  } catch {
    return {
      ok: false,
      result: signal.aborted
        ? failure("TIMEOUT", "The server took too long to respond.")
        : failure("NETWORK", "Could not read the server response."),
    };
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, text: new TextDecoder().decode(bytes) };
}

async function parseResponse<T>(response: Response, signal: AbortSignal): Promise<ApiResult<T>> {
  const body = await readBodyLimited(response, signal);
  if (!body.ok) return body.result;

  let payload: unknown;
  try {
    payload = JSON.parse(body.text) as unknown;
  } catch {
    return failure(
      `HTTP_${response.status}`,
      `The server returned ${response.status} with no JSON body.`,
    );
  }

  if (!response.ok) {
    const errorBody = payload as Partial<ApiErrorBody>;
    return failure(
      errorBody.code ?? `HTTP_${response.status}`,
      errorBody.error ?? "Request failed.",
    );
  }

  return { ok: true, data: payload as T };
}

/**
 * Performs an API request from the background worker: identity headers,
 * timeouts, safe GET retries, and a persisted 5-minute cache with bounded stale
 * fallback only for network/timeout/server-retry failures.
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
  let allowStale = false;

  for (let attempt = 0; attempt <= (isRead ? RETRIES : 0); attempt += 1) {
    if (attempt > 0) await sleep(250 * 2 ** (attempt - 1));

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    let response: Response;
    try {
      response = await fetch(url, { ...init, signal: controller.signal });
    } catch (error) {
      clearTimeout(timer);
      allowStale = true;
      lastFailure =
        controller.signal.aborted || (error instanceof DOMException && error.name === "AbortError")
          ? failure("TIMEOUT", "The server took too long to respond.")
          : failure("NETWORK", "Could not reach the server.");
      continue;
    }

    if (isRead && retryable(response.status) && attempt < RETRIES) {
      clearTimeout(timer);
      await response.body?.cancel().catch(() => undefined);
      allowStale = true;
      lastFailure = failure(`HTTP_${response.status}`, "The server is busy. Retrying…");
      continue;
    }

    let parsed: ApiResult<T>;
    try {
      parsed = await parseResponse<T>(response, controller.signal);
    } finally {
      clearTimeout(timer);
    }

    if (parsed.ok) {
      if (isRead && cacheKey !== undefined) await writeCache(cacheKey, parsed.data);
      return parsed;
    }

    if (response.ok) {
      allowStale = parsed.error.code === "TIMEOUT" || parsed.error.code === "NETWORK";
    } else {
      allowStale = isRead && retryable(response.status);
    }
    if (!isRead) await clearApiCache();
    lastFailure = parsed;
    if (!isRead || !retryable(response.status)) break;
  }

  if (isRead && cacheKey !== undefined && allowStale) {
    const stale = await readCache(cacheKey);
    if (stale !== null && Date.now() - stale.at <= STALE_MAX_AGE_MS) {
      return { ok: true, data: stale.data as T, stale: true };
    }
  }

  return lastFailure;
}
