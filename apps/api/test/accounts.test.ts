import { describe, expect, test } from "vitest";
import { env } from "cloudflare:test";
import { makeSegments, newAnon, newVideoId } from "./helpers";
import {
  findUserById,
  getOrCreateAnonUser,
  getOrCreateGoogleUser,
  mergeAnonIntoGoogle,
  toAuthUser,
} from "../src/db/users";
import { createCaption } from "../src/services/captions";
import { applyVote } from "../src/services/votes";

describe("anonymous to Google merge", () => {
  test("moves captions and votes to the Google account", async () => {
    const anon = await getOrCreateAnonUser(env.DB, newAnon());
    const google = await getOrCreateGoogleUser(env.DB, `merge-${crypto.randomUUID()}`, "Merged");
    const other = await getOrCreateGoogleUser(env.DB, `other-${crypto.randomUUID()}`, "Other");

    const videoId = newVideoId();
    const own = await createCaption(env.DB, toAuthUser(anon), {
      videoId,
      language: "en",
      segments: makeSegments(2),
    });

    const target = await createCaption(env.DB, toAuthUser(other), {
      videoId: newVideoId(),
      language: "en",
      segments: makeSegments(2),
    });
    await applyVote(env.DB, toAuthUser(anon), target.id, 1);

    const merged = await mergeAnonIntoGoogle(env.DB, anon.anon_id ?? "", google);

    expect(merged.id).toBe(google.id);
    expect(await findUserById(env.DB, anon.id)).toBeNull();

    const caption = await env.DB.prepare(`SELECT user_id FROM captions WHERE id = ?`)
      .bind(own.id)
      .first<{ user_id: string }>();
    expect(caption?.user_id).toBe(google.id);

    const vote = await env.DB.prepare(`SELECT user_id FROM votes WHERE caption_id = ?`)
      .bind(target.id)
      .first<{ user_id: string }>();
    expect(vote?.user_id).toBe(google.id);

    const adopted = await env.DB.prepare(`SELECT anon_id FROM users WHERE id = ?`)
      .bind(google.id)
      .first<{ anon_id: string | null }>();
    expect(adopted?.anon_id).toBe(anon.anon_id);
  });
});
