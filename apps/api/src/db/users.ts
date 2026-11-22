import type { UserKind, UserProfile } from "@yt-captions/shared";
import type { AuthUser } from "../types";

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
       RETURNING ${COLUMNS}`,
    )
    .bind(crypto.randomUUID(), anonId, now)
    .first<UserRow>();

  if (row === null) throw new Error("could not create anonymous user");
  return row;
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
 * Links an anonymous identity to a Google account. When both users already
 * exist their content is merged into the oldest account so canonical ids stay
 * stable. Returns the surviving user.
 */
export async function mergeAnonIntoGoogle(
  db: D1Database,
  anonId: string,
  googleUser: UserRow,
): Promise<UserRow> {
  const anon = await db
    .prepare(`SELECT ${COLUMNS} FROM users WHERE anon_id = ?`)
    .bind(anonId)
    .first<UserRow>();

  if (anon === null || anon.id === googleUser.id) {
    if (anon !== null && anon.id === googleUser.id) return googleUser;
    // Adopt the anonymous id so the extension keeps its history.
    const adopted = await db
      .prepare(
        `UPDATE users SET anon_id = COALESCE(anon_id, ?), kind = 'google'
         WHERE id = ? AND (anon_id IS NULL OR anon_id = ?)
         RETURNING ${COLUMNS}`,
      )
      .bind(anonId, googleUser.id, anonId)
      .first<UserRow>();
    return adopted ?? googleUser;
  }

  // Move content from the anonymous user to the Google user. Votes/reports
  // that collide with the Google account are dropped first (the account's
  // existing state wins). Captions have UNIQUE(user_id, video_id, language), so
  // a colliding caption stays on the anon row; the anon user is only deleted
  // when nothing is left to lose.
  await db.batch([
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
    db
      .prepare(`UPDATE users SET reputation = reputation + ? WHERE id = ?`)
      .bind(anon.reputation, googleUser.id),
  ]);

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
    await db
      .prepare(`UPDATE users SET anon_id = ? WHERE id = ? AND anon_id IS NULL`)
      .bind(anonId, googleUser.id)
      .run();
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
