export interface ReportRow {
  id: string;
  user_id: string;
  caption_id: string;
  reason: string;
  created_at: string;
}

export async function insertReportStatement(
  db: D1Database,
  input: {
    id: string;
    userId: string;
    captionId: string;
    reason: string;
    now: string;
  },
): Promise<D1PreparedStatement> {
  return db
    .prepare(
      `INSERT INTO reports (id, user_id, caption_id, reason, created_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id, caption_id) DO NOTHING`,
    )
    .bind(input.id, input.userId, input.captionId, input.reason, input.now);
}

export async function countReports(db: D1Database, captionId: string): Promise<number> {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS count
       FROM reports r
       JOIN captions c ON c.id = r.caption_id
       WHERE r.caption_id = ?
         AND (c.reports_reset_at IS NULL OR r.created_at > c.reports_reset_at)`,
    )
    .bind(captionId)
    .first<{ count: number }>();
  return row?.count ?? 0;
}

export async function hasReported(
  db: D1Database,
  userId: string,
  captionId: string,
): Promise<boolean> {
  const row = await db
    .prepare(`SELECT 1 AS found FROM reports WHERE user_id = ? AND caption_id = ?`)
    .bind(userId, captionId)
    .first<{ found: number }>();
  return row !== null;
}

export function setReportCountStatement(
  db: D1Database,
  captionId: string,
  count: number,
): D1PreparedStatement {
  return db.prepare(`UPDATE captions SET reports = ? WHERE id = ?`).bind(count, captionId);
}
