import type { CaptionStatus } from "@yt-captions/shared";
import { conflict, notFound } from "../lib/errors";
import {
  getCaptionRow,
  setCaptionStatusStatement,
  toCaptionSummary,
  type CaptionRow,
} from "../db/captions";
import { recordModerationEventStatement } from "../db/moderation";
import { recomputeAuthorReputationStatement } from "../db/votes";

export type ModerationAction = "approve" | "reject" | "hide" | "restore";

const TARGET: Record<ModerationAction, CaptionStatus> = {
  approve: "published",
  reject: "removed",
  hide: "hidden",
  restore: "published",
};

/** Admin-only state transition. Every change is written to moderation_events. */
export async function moderateCaption(
  db: D1Database,
  actor: string,
  input: { captionId: string; action: ModerationAction; note?: string },
) {
  const caption = await getCaptionRow(db, input.captionId, null);
  if (caption === null) throw notFound("Caption not found.");

  if (input.action === "approve" && caption.status === "removed") {
    throw conflict("Removed captions must be restored, not approved.", "INVALID_TRANSITION");
  }
  if (input.action === "restore" && caption.status === "published") {
    throw conflict("Caption is already published.", "INVALID_TRANSITION");
  }

  const now = new Date().toISOString();
  const statements: D1PreparedStatement[] = [
    setCaptionStatusStatement(db, caption.id, TARGET[input.action], now),
  ];
  if (input.action === "approve" || input.action === "restore") {
    // A restored/approved caption starts with a clean report slate, otherwise
    // the next report would immediately cross the hide threshold again.
    statements.push(
      db.prepare(`DELETE FROM reports WHERE caption_id = ?`).bind(caption.id),
      db
        .prepare(`UPDATE captions SET reports = 0, reports_reset_at = NULL WHERE id = ?`)
        .bind(caption.id),
    );
  }
  statements.push(
    recordModerationEventStatement(db, {
      captionId: caption.id,
      actor,
      action: input.action,
      note: input.note ?? null,
      now,
    }),
    recomputeAuthorReputationStatement(db, caption.id),
  );
  const results = await db.batch(statements);
  const updated = results[0]?.results?.[0] as CaptionRow | undefined;
  if (updated === undefined) throw notFound("Caption not found.");

  const finalRow = await getCaptionRow(db, caption.id, null);
  return toCaptionSummary(finalRow ?? updated, null);
}
