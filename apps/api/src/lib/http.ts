import { z } from "zod";
import { invalid } from "./errors";

/** Parses a JSON body and turns zod failures into one readable API error. */
export async function parseJson<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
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
