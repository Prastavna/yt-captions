import type { LeaderboardEntry } from "@yt-captions/shared";
import { listTopUsers } from "./users";

export async function listLeaderboard(db: D1Database): Promise<{
  entries: LeaderboardEntry[];
  updatedAt: string | null;
}> {
  const result = await db
    .prepare(
      `SELECT rank, user_id, username, reputation, updated_at
       FROM leaderboard ORDER BY rank ASC`,
    )
    .all<{
      rank: number;
      user_id: string;
      username: string | null;
      reputation: number;
      updated_at: string;
    }>();

  return {
    entries: result.results.map((row) => ({
      rank: row.rank,
      userId: row.user_id,
      username: row.username,
      reputation: row.reputation,
    })),
    updatedAt: result.results[0]?.updated_at ?? null,
  };
}

/**
 * Replaces the snapshot atomically. The Cron Trigger runs this every ten
 * minutes; moderation and vote paths leave the live `users.reputation` correct
 * in between rebuilds.
 */
export async function rebuildLeaderboard(db: D1Database, limit = 100): Promise<number> {
  const top = await listTopUsers(db, limit);
  const now = new Date().toISOString();

  const statements: D1PreparedStatement[] = [db.prepare(`DELETE FROM leaderboard`)];
  top.forEach((user, index) => {
    statements.push(
      db
        .prepare(
          `INSERT INTO leaderboard (rank, user_id, username, reputation, updated_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .bind(index + 1, user.id, user.username, user.reputation, now),
    );
  });

  await db.batch(statements);
  return top.length;
}
