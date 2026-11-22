/**
 * API origin. Development defaults to the local Worker; production builds use
 * the placeholder Worker unless `WXT_API_BASE_URL` is set (see `.env.example`).
 */
const DEFAULT_API_BASE = import.meta.env.DEV
  ? "http://localhost:8787"
  : "https://yt-captions-api.workers.dev";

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
