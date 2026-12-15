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
    .prepare(`SELECT COUNT(*) AS count FROM reports WHERE caption_id = ?`)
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

/** Moves active reports into history before an author edit resets the count. */
export function archiveReportsStatement(
  db: D1Database,
  captionId: string,
  updatedAt: string,
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO report_history (id, user_id, caption_id, reason, created_at, archived_at)
       SELECT id, user_id, caption_id, reason, created_at, ?
       FROM reports
       WHERE caption_id = ?
         AND EXISTS (SELECT 1 FROM captions WHERE id = ? AND updated_at = ?)`,
    )
    .bind(updatedAt, captionId, captionId, updatedAt);
}

/** Deletes active reports after a successful edit (the history copy is kept). */
export function deleteReportsAfterEditStatement(
  db: D1Database,
  captionId: string,
  updatedAt: string,
): D1PreparedStatement {
  return db
    .prepare(
      `DELETE FROM reports
       WHERE caption_id = ?
         AND EXISTS (SELECT 1 FROM captions WHERE id = ? AND updated_at = ?)`,
    )
    .bind(captionId, captionId, updatedAt);
}

export function clearReportsStatement(db: D1Database, captionId: string): D1PreparedStatement {
  return db.prepare(`DELETE FROM reports WHERE caption_id = ?`).bind(captionId);
}
