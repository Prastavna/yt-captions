import { REPORT_HIDE_THRESHOLD, type ReportResponse } from "@yt-captions/shared";
import type { AuthUser } from "../types";
import { notFound } from "../lib/errors";
import { getCaptionRow } from "../db/captions";
import { countReports, insertReportStatement } from "../db/reports";
import { recomputeAuthorReputationStatement } from "../db/votes";

async function refreshReportCount(
  db: D1Database,
  captionId: string,
  userId: string,
): Promise<{ status: ReportResponse["status"]; reports: number }> {
  const current = await getCaptionRow(db, captionId, userId);
  if (current === null || current.status === "removed") throw notFound("Caption not found.");
  const reports = await countReports(db, captionId);
  await db
    .prepare(`UPDATE captions SET reports = ? WHERE id = ? AND updated_at = ?`)
    .bind(reports, captionId, current.updated_at)
    .run();
  return { status: current.status, reports };
}

/**
 * Records a report. Reporting twice is idempotent. When the threshold is
 * reached a published caption is hidden and a system moderation event is
 * written, so the admin queue can restore it after review.
 */
export async function reportCaption(
  db: D1Database,
  user: AuthUser,
  captionId: string,
  reason: string,
): Promise<ReportResponse> {
  const caption = await getCaptionRow(db, captionId, user.id);
  if (caption === null || caption.status === "removed") throw notFound("Caption not found.");
  if (caption.user_id === user.id) throw notFound("Caption not found.");

  let now = new Date().toISOString();
  if (caption.reports_reset_at !== null && now <= caption.reports_reset_at) {
    now = new Date(Date.parse(caption.reports_reset_at) + 1).toISOString();
  }

  await insertReportStatement(db, {
    id: crypto.randomUUID(),
    userId: user.id,
    captionId,
    reason,
    now,
  }).then((statement) => statement.run());

  const reports = await countReports(db, captionId);

  if (reports >= REPORT_HIDE_THRESHOLD) {
    const transitioned = await db
      .prepare(
        `UPDATE captions SET reports = ?, status = 'hidden', updated_at = ?
         WHERE id = ? AND status = 'published' AND updated_at = ?
         RETURNING id`,
      )
      .bind(reports, now, captionId, caption.updated_at)
      .first<{ id: string }>();

    if (transitioned !== null) {
      await db.batch([
        db
          .prepare(
            `INSERT INTO moderation_events (id, caption_id, actor, action, note, created_at)
             VALUES (?, ?, 'system', 'hide', ?, ?)`,
          )
          .bind(crypto.randomUUID(), captionId, `${reports} reports`, now),
        recomputeAuthorReputationStatement(db, captionId),
      ]);
      return { reports, status: "hidden", hidden: true };
    }

    const refreshed = await refreshReportCount(db, captionId, user.id);
    return {
      reports: refreshed.reports,
      status: refreshed.status,
      hidden: refreshed.status === "hidden",
    };
  }

  const refreshed = await refreshReportCount(db, captionId, user.id);
  return {
    reports: refreshed.reports,
    status: refreshed.status,
    hidden: refreshed.status === "hidden",
  };
}
