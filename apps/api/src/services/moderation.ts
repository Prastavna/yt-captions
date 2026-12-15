import type { CaptionStatus } from "@yt-captions/shared";
import { conflict, notFound } from "../lib/errors";
import {
  getCaptionRow,
  setCaptionStatusStatement,
  toCaptionSummary,
  type CaptionRow,
} from "../db/captions";
import { recordModerationEventIfChangedStatement } from "../db/moderation";
import { clearReportsStatement } from "../db/reports";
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
  const target = TARGET[input.action];
  const statements: D1PreparedStatement[] = [
    setCaptionStatusStatement(db, caption.id, target, now, caption.status),
    recordModerationEventIfChangedStatement(db, {
      captionId: caption.id,
      actor,
      action: input.action,
      note: input.note ?? null,
      now,
    }),
  ];
  if (input.action === "approve" || input.action === "restore") {
    // A restored/approved caption starts with a clean report slate, otherwise
    // the next report would immediately cross the hide threshold again.
    statements.push(
      clearReportsStatement(db, caption.id),
      db
        .prepare(
          `UPDATE captions SET reports = 0
           WHERE id = ? AND status = ? AND updated_at = ?`,
        )
        .bind(caption.id, target, now),
    );
  }
  statements.push(recomputeAuthorReputationStatement(db, caption.id));
  const results = await db.batch(statements);
  const updated = results[0]?.results?.[0] as CaptionRow | undefined;
  if (updated === undefined) {
    throw conflict("Caption state changed. Reload and try again.", "CAPTION_CHANGED");
  }

  const finalRow = await getCaptionRow(db, caption.id, null);
  return toCaptionSummary(finalRow ?? updated, null);
}
