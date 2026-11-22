/**
 * API origin. Override at build time with `WXT_API_BASE_URL` (see
 * `.env.example`); the committed default is the placeholder Worker.
 */
const DEFAULT_API_BASE = "https://yt-captions-api.workers.dev";

export function apiBaseUrl(): string {
  const configured = import.meta.env.WXT_API_BASE_URL;
  const value = typeof configured === "string" && configured !== "" ? configured : DEFAULT_API_BASE;
  return value.replace(/\/+$/, "");
}

export function apiUrl(path: string): string {
  return path.startsWith("http")
    ? path
    : `${apiBaseUrl()}${path.startsWith("/") ? "" : "/"}${path}`;
}
