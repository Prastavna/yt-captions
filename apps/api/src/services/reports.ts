import { REPORT_HIDE_THRESHOLD, type ReportResponse } from "@yt-captions/shared";
import type { AuthUser } from "../types";
import { notFound } from "../lib/errors";
import { getCaptionRow } from "../db/captions";
import { countReports, insertReportStatement } from "../db/reports";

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

  const now = new Date().toISOString();
  await insertReportStatement(db, {
    id: crypto.randomUUID(),
    userId: user.id,
    captionId,
    reason,
    now,
  }).then((statement) => statement.run());

  const reports = await countReports(db, captionId);
  let status = caption.status;

  if (reports >= REPORT_HIDE_THRESHOLD && status === "published") {
    await db.batch([
      db
        .prepare(`UPDATE captions SET reports = ?, status = 'hidden', updated_at = ? WHERE id = ?`)
        .bind(reports, now, captionId),
      db
        .prepare(`INSERT INTO moderation_events (id, caption_id, actor, action, note, created_at)
                  VALUES (?, ?, 'system', 'hide', ?, ?)`)
        .bind(crypto.randomUUID(), captionId, `${reports} reports`, now),
    ]);
    status = "hidden";
  } else {
    await db.prepare(`UPDATE captions SET reports = ? WHERE id = ?`).bind(reports, captionId).run();
  }

  return { reports, status, hidden: status === "hidden" };
}
