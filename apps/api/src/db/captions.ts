import type {
  CaptionDetail,
  CaptionStatus,
  CaptionSummary,
  CaptionSegment,
} from "@yt-captions/shared";

export interface CaptionRow {
  id: string;
  video_id: string;
  language: string;
  user_id: string;
  title: string | null;
  segments: string;
  segments_hash: string;
  line_count: number;
  duration_ms: number;
  upvotes: number;
  downvotes: number;
  score: number;
  reports: number;
  status: CaptionStatus;
  created_at: string;
  updated_at: string;
  author_name?: string | null;
  my_vote?: number | null;
}

const SELECT_CAPTION = `
  SELECT c.*, u.username AS author_name,
    (SELECT v.value FROM votes v WHERE v.caption_id = c.id AND v.user_id = ?) AS my_vote
  FROM captions c
  JOIN users u ON u.id = c.user_id
`;

function parseSegments(raw: string): CaptionSegment[] {
  try {
    return JSON.parse(raw) as CaptionSegment[];
  } catch {
    return [];
  }
}

export function toCaptionSummary(row: CaptionRow, viewerId: string | null): CaptionSummary {
  return {
    id: row.id,
    videoId: row.video_id,
    language: row.language,
    title: row.title,
    lineCount: row.line_count,
    durationMs: row.duration_ms,
    upvotes: row.upvotes,
    downvotes: row.downvotes,
    score: row.score,
    reports: row.reports,
    status: row.status,
    authorId: row.user_id,
    authorName: row.author_name ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    myVote: row.my_vote === 1 || row.my_vote === -1 ? row.my_vote : null,
    mine: row.user_id === viewerId,
  };
}

export function toCaptionDetail(row: CaptionRow, viewerId: string | null): CaptionDetail {
  return {
    ...toCaptionSummary(row, viewerId),
    segments: parseSegments(row.segments),
  };
}

export async function getCaptionRow(
  db: D1Database,
  id: string,
  viewerId: string | null,
): Promise<CaptionRow | null> {
  return db.prepare(`${SELECT_CAPTION} WHERE c.id = ?`).bind(viewerId, id).first<CaptionRow>();
}

export async function listPublishedCaptions(
  db: D1Database,
  videoId: string,
  language: string | null,
  limit: number,
  viewerId: string | null,
): Promise<CaptionRow[]> {
  if (language === null) {
    const result = await db
      .prepare(
        `${SELECT_CAPTION}
         WHERE c.video_id = ? AND c.status = 'published'
         ORDER BY c.score DESC, c.created_at ASC
         LIMIT ?`,
      )
      .bind(viewerId, videoId, limit)
      .all<CaptionRow>();
    return result.results;
  }

  const result = await db
    .prepare(
      `${SELECT_CAPTION}
       WHERE c.video_id = ? AND c.language = ? AND c.status = 'published'
       ORDER BY c.score DESC, c.created_at ASC
       LIMIT ?`,
    )
    .bind(viewerId, videoId, language, limit)
    .all<CaptionRow>();
  return result.results;
}

export async function listCaptionsByUser(
  db: D1Database,
  userId: string,
  limit = 100,
): Promise<CaptionRow[]> {
  const result = await db
    .prepare(`${SELECT_CAPTION} WHERE c.user_id = ? ORDER BY c.created_at DESC LIMIT ?`)
    .bind(userId, userId, limit)
    .all<CaptionRow>();
  return result.results;
}

export async function listModerationQueue(
  db: D1Database,
  status: CaptionStatus,
  limit: number,
): Promise<CaptionRow[]> {
  const result = await db
    .prepare(
      `${SELECT_CAPTION}
       WHERE c.status = ?
       ORDER BY c.reports DESC, c.created_at ASC
       LIMIT ?`,
    )
    .bind(null, status, limit)
    .all<CaptionRow>();
  return result.results;
}

export interface NewCaptionRow {
  id: string;
  videoId: string;
  language: string;
  userId: string;
  title: string | null;
  segments: CaptionSegment[];
  segmentsHash: string;
  lineCount: number;
  durationMs: number;
  status: CaptionStatus;
  now: string;
}

export async function insertCaption(db: D1Database, input: NewCaptionRow): Promise<CaptionRow> {
  const row = await db
    .prepare(
      `INSERT INTO captions (
         id, video_id, language, user_id, title, segments, segments_hash,
         line_count, duration_ms, status, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       RETURNING *`,
    )
    .bind(
      input.id,
      input.videoId,
      input.language,
      input.userId,
      input.title,
      JSON.stringify(input.segments),
      input.segmentsHash,
      input.lineCount,
      input.durationMs,
      input.status,
      input.now,
      input.now,
    )
    .first<CaptionRow>();

  if (row === null) throw new Error("could not insert caption");
  return row;
}

export function updateCaptionContentStatement(
  db: D1Database,
  id: string,
  expectedStatus: CaptionStatus,
  title: string | null,
  segments: CaptionSegment[],
  segmentsHash: string,
  lineCount: number,
  durationMs: number,
  status: CaptionStatus,
  now: string,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE captions SET
         title = ?, segments = ?, segments_hash = ?, line_count = ?, duration_ms = ?,
         reports = 0, status = ?, updated_at = ?
       WHERE id = ? AND status = ?
       RETURNING *`,
    )
    .bind(
      title,
      JSON.stringify(segments),
      segmentsHash,
      lineCount,
      durationMs,
      status,
      now,
      id,
      expectedStatus,
    );
}

export function setCaptionStatusStatement(
  db: D1Database,
  id: string,
  status: CaptionStatus,
  now: string,
  expectedStatus?: CaptionStatus,
): D1PreparedStatement {
  if (expectedStatus === undefined) {
    return db
      .prepare(`UPDATE captions SET status = ?, updated_at = ? WHERE id = ? RETURNING *`)
      .bind(status, now, id);
  }
  return db
    .prepare(
      `UPDATE captions SET status = ?, updated_at = ? WHERE id = ? AND status = ? RETURNING *`,
    )
    .bind(status, now, id, expectedStatus);
}

export async function setCaptionStatus(
  db: D1Database,
  id: string,
  status: CaptionStatus,
  now: string,
): Promise<CaptionRow | null> {
  return setCaptionStatusStatement(db, id, status, now).first<CaptionRow>();
}

export async function softDeleteCaption(db: D1Database, id: string, now: string): Promise<void> {
  await db
    .prepare(`UPDATE captions SET status = 'removed', updated_at = ? WHERE id = ?`)
    .bind(now, id)
    .run();
}

export async function listPublishedLanguages(db: D1Database, videoId: string): Promise<string[]> {
  const result = await db
    .prepare(
      `SELECT language, COUNT(*) AS count, MAX(score) AS best
       FROM captions
       WHERE video_id = ? AND status = 'published'
       GROUP BY language
       ORDER BY best DESC, language ASC`,
    )
    .bind(videoId)
    .all<{ language: string; count: number; best: number }>();
  return result.results.map((row) => row.language);
}

export async function countPublishedForVideo(db: D1Database, videoId: string): Promise<number> {
  const row = await db
    .prepare(`SELECT COUNT(*) AS count FROM captions WHERE video_id = ? AND status = 'published'`)
    .bind(videoId)
    .first<{ count: number }>();
  return row?.count ?? 0;
}
