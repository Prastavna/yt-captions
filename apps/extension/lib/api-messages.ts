import type { ApiResult } from "@yt-captions/shared";

export type ApiMethod = "GET" | "POST" | "PUT" | "DELETE";

export interface ApiRequestMessage {
  type: "ytc:api";
  path: string;
  method?: ApiMethod;
  body?: unknown;
}

export function isApiRequestMessage(value: unknown): value is ApiRequestMessage {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return record.type === "ytc:api" && typeof record.path === "string";
}

export interface SignInMessage {
  type: "ytc:auth:sign-in";
}

export function isSignInMessage(value: unknown): value is SignInMessage {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { type?: unknown }).type === "ytc:auth:sign-in"
  );
}

export interface SignOutMessage {
  type: "ytc:auth:sign-out";
}

export function isSignOutMessage(value: unknown): value is SignOutMessage {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { type?: unknown }).type === "ytc:auth:sign-out"
  );
}

export interface SyncMessage {
  type: "ytc:sync";
}

export function isSyncMessage(value: unknown): value is SyncMessage {
  return (
    typeof value === "object" && value !== null && (value as { type?: unknown }).type === "ytc:sync"
  );
}

export type BackgroundResult<T> = ApiResult<T>;
