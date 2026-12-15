import { browser } from "wxt/browser";
import { ANON_TOKEN_HEADER, type ApiResult } from "@yt-captions/shared";
import { apiUrl } from "./api-config";
import { requestApi } from "./api-core";
import {
  clearAnonCredential,
  clearAuthSession,
  ensureAnonCredential,
  getAuthSession,
} from "./identity";
import { logError } from "./error-log";
import type { ApiMethod, ApiRequestMessage } from "./api-messages";

/** Runs inside the background worker: attaches identity and calls the API. */
export async function handleApiMessage(message: ApiRequestMessage): Promise<ApiResult<unknown>> {
  if (!message.path.startsWith("/v1/")) {
    return { ok: false, error: { code: "BAD_PATH", error: "Only /v1 API paths are allowed." } };
  }

  const [anonCredential, session] = await Promise.all([ensureAnonCredential(), getAuthSession()]);
  const method = (message.method ?? "GET").toUpperCase() as ApiMethod;
  const headers = new Headers({ Accept: "application/json" });
  if (anonCredential !== null) headers.set(ANON_TOKEN_HEADER, anonCredential.token);
  if (session !== null) headers.set("Authorization", `Bearer ${session.token}`);
  if (message.body !== undefined) headers.set("Content-Type", "application/json");

  const result = await requestApi<unknown>(apiUrl(message.path), {
    method,
    headers,
    body: message.body === undefined ? undefined : JSON.stringify(message.body),
    cacheKey:
      method === "GET"
        ? `${session?.user.id ?? anonCredential?.userId ?? "anon"}:${message.path}`
        : undefined,
  });

  if (
    !result.ok &&
    (result.error.code === "INVALID_TOKEN" || result.error.code === "TOKEN_EXPIRED")
  ) {
    if (session !== null) await clearAuthSession();
    else await clearAnonCredential();
  }
  if (!result.ok && result.error.code !== "NOT_FOUND") {
    await logError(result.error.code, result.error.error, message.path);
  }

  return result;
}

/** Client-side helper for popup, content script and drawer. */
export async function apiRequest<T>(
  path: string,
  options: { method?: ApiMethod; body?: unknown } = {},
): Promise<ApiResult<T>> {
  try {
    const response = (await browser.runtime.sendMessage({
      type: "ytc:api",
      path,
      method: options.method ?? "GET",
      body: options.body,
    } satisfies ApiRequestMessage)) as ApiResult<T> | undefined;

    return (
      response ?? {
        ok: false,
        error: { code: "NO_BACKGROUND", error: "The extension worker is unavailable." },
      }
    );
  } catch {
    return {
      ok: false,
      error: { code: "NO_BACKGROUND", error: "The extension worker is unavailable." },
    };
  }
}

import { ApiClientError } from "./api-error";

export { ApiClientError };

export async function api<T>(
  path: string,
  options: { method?: ApiMethod; body?: unknown } = {},
): Promise<T> {
  const result = await apiRequest<T>(path, options);
  if (!result.ok) throw new ApiClientError(result.error.code, result.error.error);
  return result.data;
}
