import type { UserKind, UserProfile } from "@yt-captions/shared";
import type { AuthUser } from "../types";
import { recomputeAuthorReputationStatement, recomputeVotesStatement } from "./votes";

export interface UserRow {
  id: string;
  kind: UserKind;
  anon_id: string | null;
  google_id: string | null;
  username: string | null;
  reputation: number;
  created_at: string;
}

const COLUMNS = "id, kind, anon_id, google_id, username, reputation, created_at";

export function toAuthUser(row: UserRow): AuthUser {
  return {
    id: row.id,
    kind: row.kind,
    username: row.username,
    reputation: row.reputation,
    createdAt: row.created_at,
  };
}

export function toUserProfile(row: UserRow): UserProfile {
  return {
    id: row.id,
    kind: row.kind,
    username: row.username,
    reputation: row.reputation,
    createdAt: row.created_at,
  };
}

export async function findUserById(db: D1Database, id: string): Promise<UserRow | null> {
  return db.prepare(`SELECT ${COLUMNS} FROM users WHERE id = ?`).bind(id).first<UserRow>();
}

export async function getUserById(db: D1Database, id: string): Promise<UserRow | null> {
  return findUserById(db, id);
}

/** Creates a server-owned anonymous user and returns it. */
export async function createAnonUser(
  db: D1Database,
  now = new Date().toISOString(),
): Promise<UserRow> {
  const row = await db
    .prepare(
      `INSERT INTO users (id, kind, anon_id, created_at)
       VALUES (?, 'anon', ?, ?)
       RETURNING ${COLUMNS}`,
    )
    .bind(crypto.randomUUID(), crypto.randomUUID(), now)
    .first<UserRow>();

  if (row === null) throw new Error("could not create anonymous user");
  return row;
}

/**
 * Test/import helper for a known anonymous seed. Never returns a Google row
 * and never retargets an existing credential.
 */
export async function getOrCreateAnonUser(
  db: D1Database,
  anonId: string,
  now = new Date().toISOString(),
): Promise<UserRow> {
  const row = await db
    .prepare(
      `INSERT INTO users (id, kind, anon_id, created_at)
       VALUES (?, 'anon', ?, ?)
       ON CONFLICT(anon_id) DO UPDATE SET anon_id = excluded.anon_id
       WHERE users.kind = 'anon'
       RETURNING ${COLUMNS}`,
    )
    .bind(crypto.randomUUID(), anonId, now)
    .first<UserRow>();

  if (row === null) throw new Error("could not create anonymous user");
  return row;
}

function recomputeUserReputationStatement(db: D1Database, userId: string): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE users SET reputation = (
         SELECT COUNT(*)
         FROM votes v
         JOIN captions c ON c.id = v.caption_id
         WHERE c.user_id = ? AND v.value = 1 AND c.status = 'published'
       )
       WHERE id = ?`,
    )
    .bind(userId, userId);
}

export async function getOrCreateGoogleUser(
  db: D1Database,
  googleId: string,
  username: string | null,
  now = new Date().toISOString(),
): Promise<UserRow> {
  const row = await db
    .prepare(
      `INSERT INTO users (id, kind, google_id, username, created_at)
       VALUES (?, 'google', ?, ?, ?)
       ON CONFLICT(google_id) DO UPDATE SET
         username = COALESCE(excluded.username, users.username),
         kind = 'google'
       RETURNING ${COLUMNS}`,
    )
    .bind(crypto.randomUUID(), googleId, username, now)
    .first<UserRow>();

  if (row === null) throw new Error("could not create google user");
  return row;
}

/**
 * Links a server-owned anonymous user to a Google account. The source must be
 * an unlinked anonymous row: a linked Google row or a previously merged row
 * (anon_id cleared) is never a merge source or target. Returns the surviving
 * Google user.
 */
export async function mergeAnonIntoGoogle(
  db: D1Database,
  anonUserId: string,
  googleUser: UserRow,
): Promise<UserRow> {
  const anon = await db
    .prepare(
      `SELECT ${COLUMNS} FROM users
       WHERE id = ? AND kind = 'anon' AND google_id IS NULL AND anon_id IS NOT NULL`,
    )
    .bind(anonUserId)
    .first<UserRow>();

  if (anon === null || anon.id === googleUser.id) return googleUser;

  // Captions that collide with the Google account's own caption stay on the
  // source row; votes/reports that collide are dropped (the account's existing
  // state wins) and the counts they affected must be recomputed.
  const collidingVotes = await db
    .prepare(
      `SELECT caption_id FROM votes
       WHERE user_id = ? AND caption_id IN (SELECT caption_id FROM votes WHERE user_id = ?)`,
    )
    .bind(anon.id, googleUser.id)
    .all<{ caption_id: string }>();

  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        `DELETE FROM votes
         WHERE user_id = ? AND caption_id IN (SELECT caption_id FROM votes WHERE user_id = ?)`,
      )
      .bind(anon.id, googleUser.id),
    db
      .prepare(
        `DELETE FROM reports
         WHERE user_id = ? AND caption_id IN (SELECT caption_id FROM reports WHERE user_id = ?)`,
      )
      .bind(anon.id, googleUser.id),
    db
      .prepare(`UPDATE OR IGNORE captions SET user_id = ? WHERE user_id = ?`)
      .bind(googleUser.id, anon.id),
    db
      .prepare(`UPDATE OR IGNORE votes SET user_id = ? WHERE user_id = ?`)
      .bind(googleUser.id, anon.id),
    db
      .prepare(`UPDATE OR IGNORE reports SET user_id = ? WHERE user_id = ?`)
      .bind(googleUser.id, anon.id),
  ];

  for (const { caption_id: captionId } of collidingVotes.results) {
    statements.push(recomputeVotesStatement(db, captionId));
    statements.push(recomputeAuthorReputationStatement(db, captionId));
  }

  // Make the merge single-use: the source loses its credential and reputation,
  // and the Google row never keeps an anon_id.
  statements.push(
    db.prepare(`UPDATE users SET anon_id = NULL, reputation = 0 WHERE id = ?`).bind(anon.id),
    db.prepare(`UPDATE users SET anon_id = NULL WHERE id = ?`).bind(googleUser.id),
    recomputeUserReputationStatement(db, googleUser.id),
  );

  await db.batch(statements);

  const remaining = await db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM captions WHERE user_id = ?) AS captions,
         (SELECT COUNT(*) FROM votes WHERE user_id = ?) AS votes,
         (SELECT COUNT(*) FROM reports WHERE user_id = ?) AS reports`,
    )
    .bind(anon.id, anon.id, anon.id)
    .first<{ captions: number; votes: number; reports: number }>();

  if (
    (remaining?.captions ?? 0) === 0 &&
    (remaining?.votes ?? 0) === 0 &&
    (remaining?.reports ?? 0) === 0
  ) {
    await db.prepare(`DELETE FROM users WHERE id = ?`).bind(anon.id).run();
  }

  const merged = await findUserById(db, googleUser.id);
  if (merged === null) throw new Error("could not merge users");
  return merged;
}

export async function listTopUsers(
  db: D1Database,
  limit: number,
): Promise<Array<Pick<UserRow, "id" | "username" | "reputation">>> {
  const result = await db
    .prepare(
      `SELECT id, username, reputation FROM users
       WHERE reputation > 0
       ORDER BY reputation DESC, created_at ASC
       LIMIT ?`,
    )
    .bind(limit)
    .all<Pick<UserRow, "id" | "username" | "reputation">>();
  return result.results;
}
