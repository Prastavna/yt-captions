/** Epoch-hour bucket used by the D1 quota counters. */
export function hourWindow(nowMs = Date.now()): number {
  return Math.floor(nowMs / 3_600_000);
}

/**
 * Atomically consumes one unit of an hourly quota.
 *
 * The upsert only increments while the stored count is below the limit, so a
 * rejected request cannot grow the counter and locked-out users stay locked
 * out for the rest of the hour.
 */
export async function consumeQuota(
  db: D1Database,
  userId: string,
  action: string,
  limit: number,
  windowStart = hourWindow(),
): Promise<{ allowed: boolean; used: number; remaining: number }> {
  const row = await db
    .prepare(
      `INSERT INTO rate_limits (user_id, action, window_start, count)
       VALUES (?, ?, ?, 1)
       ON CONFLICT(user_id, action, window_start) DO UPDATE SET
         count = count + 1
       WHERE rate_limits.count < ?
       RETURNING count`,
    )
    .bind(userId, action, windowStart, limit)
    .first<{ count: number }>();

  if (row === null) {
    return { allowed: false, used: limit, remaining: 0 };
  }
  return { allowed: true, used: row.count, remaining: Math.max(0, limit - row.count) };
}

export async function purgeOldQuotas(db: D1Database, olderThanWindow: number): Promise<void> {
  await db.prepare(`DELETE FROM rate_limits WHERE window_start < ?`).bind(olderThanWindow).run();
}
