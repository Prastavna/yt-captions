export interface OAuthStateRow {
  state: string;
  challenge: string;
  verifier: string;
  redirect_uri: string;
  anon_id: string | null;
  created_at: string;
  expires_at: string;
}

export interface AuthCodeRow {
  code_hash: string;
  user_id: string;
  challenge: string;
  created_at: string;
  expires_at: string;
  used_at?: string | null;
}

export async function insertOAuthState(db: D1Database, row: OAuthStateRow): Promise<void> {
  await db
    .prepare(
      `INSERT INTO oauth_states (state, challenge, verifier, redirect_uri, anon_id, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      row.state,
      row.challenge,
      row.verifier,
      row.redirect_uri,
      row.anon_id,
      row.created_at,
      row.expires_at,
    )
    .run();
}

export async function consumeOAuthState(
  db: D1Database,
  state: string,
  now: string,
): Promise<OAuthStateRow | null> {
  return db
    .prepare(`DELETE FROM oauth_states WHERE state = ? AND expires_at > ? RETURNING *`)
    .bind(state, now)
    .first<OAuthStateRow>();
}

export async function findOAuthState(
  db: D1Database,
  state: string,
  now: string,
): Promise<OAuthStateRow | null> {
  return db
    .prepare(`SELECT * FROM oauth_states WHERE state = ? AND expires_at > ?`)
    .bind(state, now)
    .first<OAuthStateRow>();
}

export async function insertAuthCode(db: D1Database, row: AuthCodeRow): Promise<void> {
  await db
    .prepare(
      `INSERT INTO auth_codes (code_hash, user_id, challenge, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .bind(row.code_hash, row.user_id, row.challenge, row.created_at, row.expires_at)
    .run();
}

export async function consumeAuthCode(
  db: D1Database,
  codeHash: string,
  challenge: string,
  now: string,
): Promise<AuthCodeRow | null> {
  return db
    .prepare(
      `UPDATE auth_codes SET used_at = ?
       WHERE code_hash = ? AND challenge = ? AND used_at IS NULL AND expires_at > ?
       RETURNING *`,
    )
    .bind(now, codeHash, challenge, now)
    .first<AuthCodeRow>();
}

export async function purgeExpiredAuth(db: D1Database, now: string): Promise<void> {
  await db.batch([
    db.prepare(`DELETE FROM oauth_states WHERE expires_at <= ?`).bind(now),
    db.prepare(`DELETE FROM auth_codes WHERE expires_at <= ?`).bind(now),
  ]);
}
