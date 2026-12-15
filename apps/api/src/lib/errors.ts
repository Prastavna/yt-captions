import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { ApiErrorBody } from "@yt-captions/shared";

/** An error that can be returned to a client without leaking internals. */
export class ApiError extends Error {
  readonly status: ContentfulStatusCode;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: ContentfulStatusCode, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function invalid(message: string, details?: unknown): ApiError {
  return new ApiError(400, "INVALID_REQUEST", message, details);
}

export function payloadTooLarge(message = "Request body is too large."): ApiError {
  return new ApiError(413, "PAYLOAD_TOO_LARGE", message);
}

export function unauthorized(message = "Sign-in or an anonymous id is required."): ApiError {
  return new ApiError(401, "UNAUTHORIZED", message);
}

export function forbidden(message = "You do not own this resource."): ApiError {
  return new ApiError(403, "FORBIDDEN", message);
}

export function notFound(message = "Not found."): ApiError {
  return new ApiError(404, "NOT_FOUND", message);
}

export function conflict(message: string, code = "CONFLICT"): ApiError {
  return new ApiError(409, code, message);
}

export function tooMany(message = "Too many requests. Try again later."): ApiError {
  return new ApiError(429, "RATE_LIMITED", message);
}

export function unavailable(
  message = "This feature is not configured.",
  code = "UNAVAILABLE",
): ApiError {
  return new ApiError(503, code, message);
}

export function errorBody(error: unknown): ApiErrorBody {
  if (error instanceof ApiError) {
    return { error: error.message, code: error.code };
  }

  // SQLite unique-violation messages are specific enough to map safely.
  if (error instanceof Error && /UNIQUE constraint failed/i.test(error.message)) {
    return { error: "This record already exists.", code: "CONFLICT" };
  }

  return { error: "Internal server error.", code: "INTERNAL" };
}
