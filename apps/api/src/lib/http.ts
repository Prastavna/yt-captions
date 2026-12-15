import { z } from "zod";
import { LIMITS } from "@yt-captions/shared";
import { ApiError, invalid, payloadTooLarge } from "./errors";

/** JSON body cap: the caption payload limit plus room for the JSON envelope. */
export const MAX_JSON_BODY_BYTES = LIMITS.maxPayloadBytes + 64 * 1024;

async function readBodyLimited(request: Request, maxBytes: number): Promise<string> {
  const body = request.body;
  if (body === null) {
    const text = await request.text();
    if (new TextEncoder().encode(text).byteLength > maxBytes) throw payloadTooLarge();
    return text;
  }

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw payloadTooLarge();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

/** Parses a bounded JSON body and turns zod failures into one readable API error. */
export async function parseJson<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  const declared = request.headers.get("content-length");
  if (declared !== null) {
    const length = Number(declared);
    if (Number.isFinite(length) && length > MAX_JSON_BODY_BYTES) throw payloadTooLarge();
  }

  let body: unknown;
  try {
    const text = await readBodyLimited(request, MAX_JSON_BODY_BYTES);
    body = JSON.parse(text) as unknown;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw invalid("Expected a JSON body.");
  }

  const result = schema.safeParse(body);
  if (!result.success) {
    const issue = result.error.issues[0];
    const path = issue?.path.join(".");
    throw invalid(
      issue === undefined
        ? "Invalid request body."
        : `${path === "" ? "" : `${path}: `}${issue.message}`,
      result.error.issues.map((item) => ({
        path: item.path,
        message: item.message,
      })),
    );
  }

  return result.data;
}

export function parseQuery<T>(value: unknown, schema: z.ZodType<T>): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw invalid(issue?.message ?? "Invalid query parameters.");
  }
  return result.data;
}

export function parseLimit(raw: string | undefined, fallback: number, max: number): number {
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) return fallback;
  return Math.min(value, max);
}
