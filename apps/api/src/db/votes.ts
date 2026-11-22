export interface VoteRow {
  user_id: string;
  caption_id: string;
  value: -1 | 1;
  created_at: string;
  updated_at: string;
}

export async function getVote(
  db: D1Database,
  userId: string,
  captionId: string,
): Promise<VoteRow | null> {
  return db
    .prepare(`SELECT * FROM votes WHERE user_id = ? AND caption_id = ?`)
    .bind(userId, captionId)
    .first<VoteRow>();
}

export function upsertVoteStatement(
  db: D1Database,
  userId: string,
  captionId: string,
  value: -1 | 1,
  now: string,
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO votes (user_id, caption_id, value, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id, caption_id) DO UPDATE SET
         value = excluded.value,
         updated_at = excluded.updated_at`,
    )
    .bind(userId, captionId, value, now, now);
}

export function deleteVoteStatement(
  db: D1Database,
  userId: string,
  captionId: string,
): D1PreparedStatement {
  return db
    .prepare(`DELETE FROM votes WHERE user_id = ? AND caption_id = ?`)
    .bind(userId, captionId);
}

/** Rebuilds denormalised vote counts from the votes table. */
export function recomputeVotesStatement(db: D1Database, captionId: string): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE captions SET
         upvotes = (SELECT COUNT(*) FROM votes WHERE caption_id = ? AND value = 1),
         downvotes = (SELECT COUNT(*) FROM votes WHERE caption_id = ? AND value = -1),
         score = (
           SELECT COALESCE(SUM(value), 0) FROM votes WHERE caption_id = ?
         )
       WHERE id = ?`,
    )
    .bind(captionId, captionId, captionId, captionId);
}

/** Reputation = total upvotes received (the MVP leaderboard metric). */
export function recomputeAuthorReputationStatement(
  db: D1Database,
  captionId: string,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE users SET reputation = (
         SELECT COUNT(*)
         FROM votes v
         JOIN captions c ON c.id = v.caption_id
         WHERE c.user_id = users.id AND v.value = 1 AND c.status = 'published'
       )
       WHERE id = (SELECT user_id FROM captions WHERE id = ?)`,
    )
    .bind(captionId);
}
