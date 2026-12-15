import { REPORT_HIDE_THRESHOLD, type ReportResponse } from "@yt-captions/shared";
import type { AuthUser } from "../types";
import { notFound } from "../lib/errors";
import { getCaptionRow } from "../db/captions";
import { countReports, insertReportStatement } from "../db/reports";
import { recomputeAuthorReputationStatement } from "../db/votes";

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
  let status = caption.status;

  if (reports >= REPORT_HIDE_THRESHOLD) {
    const results = await db.batch([
      db
        .prepare(
          `UPDATE captions SET reports = ?, status = 'hidden', updated_at = ?
           WHERE id = ? AND status = 'published'
           RETURNING id`,
        )
        .bind(reports, now, captionId),
      db
        .prepare(
          `INSERT INTO moderation_events (id, caption_id, actor, action, note, created_at)
           SELECT ?, ?, 'system', 'hide', ?, ?
           WHERE EXISTS (
             SELECT 1 FROM captions WHERE id = ? AND status = 'hidden' AND updated_at = ?
           )`,
        )
        .bind(crypto.randomUUID(), captionId, `${reports} reports`, now, captionId, now),
      recomputeAuthorReputationStatement(db, captionId),
    ]);
    const hiddenNow = ((results[0]?.results?.length ?? 0) as number) > 0;
    if (hiddenNow) {
      status = "hidden";
    } else {
      await db
        .prepare(`UPDATE captions SET reports = ? WHERE id = ? AND status != 'removed'`)
        .bind(reports, captionId)
        .run();
      const current = await getCaptionRow(db, captionId, user.id);
      if (current === null || current.status === "removed") {
        throw notFound("Caption not found.");
      }
      status = current.status;
    }
  } else {
    await db
      .prepare(`UPDATE captions SET reports = ? WHERE id = ? AND status != 'removed'`)
      .bind(reports, captionId)
      .run();
    const current = await getCaptionRow(db, captionId, user.id);
    if (current === null || current.status === "removed") {
      throw notFound("Caption not found.");
    }
    status = current.status;
  }

  return { reports, status, hidden: status === "hidden" };
}
