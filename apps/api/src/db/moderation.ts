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
  await db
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
    )
    .run();
}
