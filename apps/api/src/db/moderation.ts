export function recordModerationEventStatement(
  db: D1Database,
  input: {
    captionId: string;
    actor: string;
    action: string;
    note?: string | null;
    now: string;
  },
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO moderation_events (id, caption_id, actor, action, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      crypto.randomUUID(),
      input.captionId,
      input.actor,
      input.action,
      input.note ?? null,
      input.now,
    );
}

/** Writes the event only when the preceding state transition changed a row. */
export function recordModerationEventIfChangedStatement(
  db: D1Database,
  input: {
    captionId: string;
    actor: string;
    action: string;
    note?: string | null;
    now: string;
  },
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO moderation_events (id, caption_id, actor, action, note, created_at)
       SELECT ?, ?, ?, ?, ?, ?
       WHERE changes() > 0`,
    )
    .bind(
      crypto.randomUUID(),
      input.captionId,
      input.actor,
      input.action,
      input.note ?? null,
      input.now,
    );
}

export async function recordModerationEvent(
  db: D1Database,
  input: {
    captionId: string;
    actor: string;
    action: string;
    note?: string | null;
    now: string;
  },
): Promise<void> {
  await recordModerationEventStatement(db, input).run();
}
