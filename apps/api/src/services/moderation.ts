import type { CaptionStatus } from "@yt-captions/shared";
import { conflict, notFound } from "../lib/errors";
import { getCaptionRow, setCaptionStatus, toCaptionSummary } from "../db/captions";
import { recordModerationEvent } from "../db/moderation";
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
  const updated = await setCaptionStatus(db, caption.id, TARGET[input.action], now);
  if (updated === null) throw notFound("Caption not found.");

  if (input.action === "approve" || input.action === "restore") {
    // A restored/approved caption starts with a clean report slate, otherwise
    // the next report would immediately cross the hide threshold again.
    await db.batch([
      db.prepare(`DELETE FROM reports WHERE caption_id = ?`).bind(caption.id),
      db.prepare(`UPDATE captions SET reports = 0 WHERE id = ?`).bind(caption.id),
    ]);
  }

  await recordModerationEvent(db, {
    captionId: caption.id,
    actor,
    action: input.action,
    note: input.note ?? null,
    now,
  });
  await recomputeAuthorReputationStatement(db, caption.id).run();

  return toCaptionSummary(updated, null);
}
