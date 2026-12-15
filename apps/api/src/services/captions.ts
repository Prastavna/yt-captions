import {
  computeScore,
  hashSegments,
  looksLikeFiller,
  type CaptionDetail,
  type CaptionInput,
  type CaptionSegment,
  type CaptionStatus,
} from "@yt-captions/shared";
import type { AuthUser } from "../types";
import { ApiError, conflict, forbidden, notFound } from "../lib/errors";
import {
  getCaptionRow,
  insertCaption,
  listCaptionsByUser,
  listModerationQueue,
  listPublishedCaptions,
  setCaptionStatus,
  softDeleteCaption,
  toCaptionDetail,
  toCaptionSummary,
  updateCaptionContentStatement,
  type CaptionRow,
} from "../db/captions";
import { archiveReportsStatement, deleteReportsAfterEditStatement } from "../db/reports";
import { recomputeAuthorReputationStatement } from "../db/votes";

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Error && /UNIQUE constraint failed/i.test(error.message);
}

function statusFor(user: AuthUser, segments: CaptionSegment[]): CaptionStatus {
  // Anonymous authors always enter review; Google users publish directly
  // unless the caption is a few lines repeated for 20+ lines.
  if (looksLikeFiller(segments)) return "pending";
  return user.kind === "google" ? "published" : "pending";
}

function durationOf(segments: CaptionSegment[]): number {
  const first = segments[0];
  const last = segments[segments.length - 1];
  return first === undefined || last === undefined ? 0 : Math.max(0, last.end - first.start);
}

async function detailFor(
  db: D1Database,
  id: string,
  viewer: AuthUser | undefined,
): Promise<CaptionDetail> {
  const row = await getCaptionRow(db, id, viewer?.id ?? null);
  if (row === null) throw notFound("Caption not found.");
  return toCaptionDetail(row, viewer?.id ?? null);
}

export async function createCaption(
  db: D1Database,
  user: AuthUser,
  input: CaptionInput,
): Promise<CaptionDetail> {
  const title = input.title?.trim() ?? null;
  const segmentsHash = await hashSegments(input.segments);
  const status = statusFor(user, input.segments);

  try {
    const row = await insertCaption(db, {
      id: crypto.randomUUID(),
      videoId: input.videoId,
      language: input.language,
      userId: user.id,
      title: title === "" ? null : title,
      segments: input.segments,
      segmentsHash,
      lineCount: input.segments.length,
      durationMs: durationOf(input.segments),
      status,
      now: new Date().toISOString(),
    });
    return detailFor(db, row.id, user);
  } catch (error) {
    if (isUniqueViolation(error)) {
      const message = error instanceof Error ? error.message : "";
      if (message.includes("captions.user_id")) {
        throw conflict(
          "You already have a caption for this video and language. Edit it instead.",
          "CAPTION_EXISTS",
        );
      }
      throw conflict("This caption has already been submitted.", "DUPLICATE_CAPTION");
    }
    throw error;
  }
}

export async function updateCaption(
  db: D1Database,
  user: AuthUser,
  id: string,
  input: { title?: string; segments: CaptionSegment[] },
): Promise<CaptionDetail> {
  const existing = await getCaptionRow(db, id, user.id);
  if (existing === null || existing.status === "removed") throw notFound("Caption not found.");
  if (existing.user_id !== user.id) throw forbidden();
  if (existing.status === "hidden") {
    throw conflict("This caption is hidden pending review and cannot be edited.", "CAPTION_HIDDEN");
  }

  const segmentsHash = await hashSegments(input.segments);
  const status = statusFor(user, input.segments);
  const now = new Date().toISOString();

  try {
    const results = await db.batch([
      updateCaptionContentStatement(
        db,
        id,
        existing.status,
        input.title?.trim() ?? existing.title,
        input.segments,
        segmentsHash,
        input.segments.length,
        durationOf(input.segments),
        status,
        now,
      ),
      archiveReportsStatement(db, id, now),
      deleteReportsAfterEditStatement(db, id, now),
      recomputeAuthorReputationStatement(db, id),
    ]);
    const updated = results[0]?.results?.[0] as CaptionRow | undefined;
    if (updated === undefined) {
      throw conflict("Caption state changed. Reload and try again.", "CAPTION_CHANGED");
    }
    return detailFor(db, id, user);
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw conflict("This caption has already been submitted.", "DUPLICATE_CAPTION");
    }
    throw error;
  }
}

export async function deleteCaption(db: D1Database, user: AuthUser, id: string): Promise<void> {
  const existing = await getCaptionRow(db, id, user.id);
  if (existing === null || existing.status === "removed") throw notFound("Caption not found.");
  if (existing.user_id !== user.id) throw forbidden();
  await softDeleteCaption(db, id, new Date().toISOString());
  await recomputeAuthorReputationStatement(db, id).run();
}

export async function getCaption(
  db: D1Database,
  id: string,
  viewer: AuthUser | undefined,
): Promise<CaptionDetail> {
  const row = await getCaptionRow(db, id, viewer?.id ?? null);
  if (row === null) throw notFound("Caption not found.");

  const visible =
    row.status !== "removed" && (row.status === "published" || viewer?.id === row.user_id);
  if (!visible) throw notFound("Caption not found.");
  return toCaptionDetail(row, viewer?.id ?? null);
}

export async function listCaptions(
  db: D1Database,
  input: { videoId: string; language: string | null; limit: number },
  viewer: AuthUser | undefined,
): Promise<CaptionRow[]> {
  return listPublishedCaptions(db, input.videoId, input.language, input.limit, viewer?.id ?? null);
}

export function summaries(rows: CaptionRow[], viewerId: string | null) {
  return rows.map((row) => toCaptionSummary(row, viewerId));
}

export async function listMine(db: D1Database, user: AuthUser) {
  const rows = await listCaptionsByUser(db, user.id);
  return rows
    .filter((row) => row.status !== "removed")
    .map((row) => toCaptionSummary(row, user.id));
}

export async function listQueue(db: D1Database, status: CaptionStatus, limit: number) {
  const rows = await listModerationQueue(db, status, limit);
  return rows.map((row) => toCaptionSummary(row, null));
}

export function ensureScore(caption: { upvotes: number; downvotes: number }): number {
  return computeScore(caption.upvotes, caption.downvotes);
}

export { setCaptionStatus, ApiError };
