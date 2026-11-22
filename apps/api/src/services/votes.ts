import type { VoteResponse } from "@yt-captions/shared";
import type { AuthUser } from "../types";
import { conflict, notFound } from "../lib/errors";
import { getCaptionRow } from "../db/captions";
import {
  deleteVoteStatement,
  getVote,
  recomputeAuthorReputationStatement,
  recomputeVotesStatement,
  upsertVoteStatement,
} from "../db/votes";

/**
 * Applies an upvote/downvote. Voting the same value again retracts the vote,
 * which is what users expect from a toggle. Counts and author reputation are
 * recomputed from the votes table in the same atomic batch.
 */
export async function applyVote(
  db: D1Database,
  user: AuthUser,
  captionId: string,
  value: -1 | 1,
): Promise<VoteResponse> {
  const caption = await getCaptionRow(db, captionId, user.id);
  if (caption === null || caption.status !== "published") throw notFound("Caption not found.");
  if (caption.user_id === user.id)
    throw conflict("You cannot vote on your own caption.", "OWN_CAPTION");

  const existing = await getVote(db, user.id, captionId);
  const retract = existing?.value === value;
  const now = new Date().toISOString();

  const statements: D1PreparedStatement[] = [];
  if (retract) {
    statements.push(deleteVoteStatement(db, user.id, captionId));
  } else {
    statements.push(upsertVoteStatement(db, user.id, captionId, value, now));
  }
  statements.push(recomputeVotesStatement(db, captionId));
  statements.push(recomputeAuthorReputationStatement(db, captionId));
  await db.batch(statements);

  const updated = await getCaptionRow(db, captionId, user.id);
  if (updated === null) throw notFound("Caption not found.");

  return {
    caption: {
      id: updated.id,
      upvotes: updated.upvotes,
      downvotes: updated.downvotes,
      score: updated.score,
    },
    vote: retract ? null : value,
  };
}

/** Removes the current user's vote, whatever its value. */
export async function retractVote(
  db: D1Database,
  user: AuthUser,
  captionId: string,
): Promise<VoteResponse> {
  const caption = await getCaptionRow(db, captionId, user.id);
  if (caption === null || caption.status !== "published") throw notFound("Caption not found.");

  await db.batch([
    deleteVoteStatement(db, user.id, captionId),
    recomputeVotesStatement(db, captionId),
    recomputeAuthorReputationStatement(db, captionId),
  ]);

  const updated = await getCaptionRow(db, captionId, user.id);
  if (updated === null) throw notFound("Caption not found.");

  return {
    caption: {
      id: updated.id,
      upvotes: updated.upvotes,
      downvotes: updated.downvotes,
      score: updated.score,
    },
    vote: null,
  };
}
