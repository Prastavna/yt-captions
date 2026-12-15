import { describe, expect, test } from "vitest";
import { env } from "cloudflare:test";
import type { CaptionDetail, CaptionSummary, CaptionsResponse } from "@yt-captions/shared";
import {
  ADMIN_TOKEN,
  call,
  captionBody,
  createCaption,
  makeSegments,
  newAnon,
  newGoogleActor,
  newVideoId,
} from "./helpers";

async function json<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

describe("votes", () => {
  test("upserts, toggles and retracts a vote", async () => {
    const author = await newGoogleActor();
    const videoId = newVideoId();
    const { caption } = await json<{ caption: CaptionDetail }>(
      await createCaption({ token: author.token }, captionBody(videoId)),
    );
    const voter = newAnon();

    const up = await call(
      `/v1/captions/${caption.id}/vote`,
      { method: "POST", body: JSON.stringify({ value: 1 }) },
      { anon: voter },
    );
    expect(up.status).toBe(200);
    expect(await json(up)).toEqual({
      caption: { id: caption.id, upvotes: 1, downvotes: 0, score: 1 },
      vote: 1,
    });

    // Same value again = retract.
    const retract = await call(
      `/v1/captions/${caption.id}/vote`,
      { method: "POST", body: JSON.stringify({ value: 1 }) },
      { anon: voter },
    );
    expect(await json(retract)).toEqual({
      caption: { id: caption.id, upvotes: 0, downvotes: 0, score: 0 },
      vote: null,
    });

    const down = await call(
      `/v1/captions/${caption.id}/vote`,
      { method: "POST", body: JSON.stringify({ value: -1 }) },
      { anon: voter },
    );
    expect(await json(down)).toEqual({
      caption: { id: caption.id, upvotes: 0, downvotes: 1, score: -1 },
      vote: -1,
    });

    const cleared = await call(
      `/v1/captions/${caption.id}/vote`,
      { method: "DELETE" },
      { anon: voter },
    );
    expect(await json(cleared)).toEqual({
      caption: { id: caption.id, upvotes: 0, downvotes: 0, score: 0 },
      vote: null,
    });
  });

  test("rejects voting on your own caption", async () => {
    const author = await newGoogleActor();
    const videoId = newVideoId();
    const { caption } = await json<{ caption: CaptionDetail }>(
      await createCaption({ token: author.token }, captionBody(videoId)),
    );

    const response = await call(
      `/v1/captions/${caption.id}/vote`,
      { method: "POST", body: JSON.stringify({ value: 1 }) },
      { token: author.token },
    );
    expect(response.status).toBe(409);
    expect((await json<{ code: string }>(response)).code).toBe("OWN_CAPTION");
  });

  test("rejects invalid vote values", async () => {
    const author = await newGoogleActor();
    const videoId = newVideoId();
    const { caption } = await json<{ caption: CaptionDetail }>(
      await createCaption({ token: author.token }, captionBody(videoId)),
    );

    const response = await call(
      `/v1/captions/${caption.id}/vote`,
      { method: "POST", body: JSON.stringify({ value: 2 }) },
      { anon: newAnon() },
    );
    expect(response.status).toBe(400);
  });
});

describe("reports and moderation", () => {
  test("five reports hide a caption; admin can restore it", async () => {
    const author = await newGoogleActor();
    const videoId = newVideoId();
    const { caption } = await json<{ caption: CaptionDetail }>(
      await createCaption({ token: author.token }, captionBody(videoId)),
    );

    let last: { reports: number; status: string; hidden: boolean } | null = null;
    for (let index = 0; index < 5; index += 1) {
      const response = await call(
        `/v1/captions/${caption.id}/report`,
        { method: "POST", body: JSON.stringify({ reason: "wrong lyrics" }) },
        { anon: newAnon() },
      );
      expect(response.status).toBe(200);
      last = await json(response);
    }

    expect(last).toEqual({ reports: 5, status: "hidden", hidden: true });
    const hideEvents = await env.DB.prepare(
      `SELECT COUNT(*) AS count FROM moderation_events WHERE caption_id = ? AND action = 'hide'`,
    )
      .bind(caption.id)
      .first<{ count: number }>();
    expect(hideEvents?.count).toBe(1);

    const publicList = await json<CaptionsResponse>(await call(`/v1/captions?videoId=${videoId}`));
    expect(publicList.captions).toHaveLength(0);

    const queue = await json<{ captions: CaptionSummary[] }>(
      await call("/v1/admin/queue?status=hidden", {}, { admin: ADMIN_TOKEN }),
    );
    expect(queue.captions.map((item) => item.id)).toContain(caption.id);

    const restored = await call(
      "/v1/admin/moderate",
      { method: "POST", body: JSON.stringify({ captionId: caption.id, action: "restore" }) },
      { admin: ADMIN_TOKEN },
    );
    expect(restored.status).toBe(200);
    expect((await json<{ caption: CaptionSummary }>(restored)).caption.status).toBe("published");

    const after = await json<CaptionsResponse>(await call(`/v1/captions?videoId=${videoId}`));
    expect(after.captions).toHaveLength(1);

    // Restoring clears the old reports, so it takes five fresh reports again.
    for (let index = 0; index < 4; index += 1) {
      const response = await call(
        `/v1/captions/${caption.id}/report`,
        { method: "POST", body: JSON.stringify({ reason: "still wrong" }) },
        { anon: newAnon() },
      );
      expect((await json<{ status: string }>(response)).status).toBe("published");
    }
    const finalReport = await call(
      `/v1/captions/${caption.id}/report`,
      { method: "POST", body: JSON.stringify({ reason: "still wrong" }) },
      { anon: newAnon() },
    );
    expect((await json<{ hidden: boolean }>(finalReport)).hidden).toBe(true);
  });

  test("reporting twice from one identity is idempotent", async () => {
    const author = await newGoogleActor();
    const videoId = newVideoId();
    const { caption } = await json<{ caption: CaptionDetail }>(
      await createCaption({ token: author.token }, captionBody(videoId)),
    );
    const reporter = newAnon();

    for (let index = 0; index < 2; index += 1) {
      const response = await call(
        `/v1/captions/${caption.id}/report`,
        { method: "POST", body: JSON.stringify({ reason: "spam" }) },
        { anon: reporter },
      );
      expect(response.status).toBe(200);
      expect((await json<{ reports: number }>(response)).reports).toBe(1);
    }
  });

  test("hidden captions cannot be edited back to published by their author", async () => {
    const author = await newGoogleActor();
    const videoId = newVideoId();
    const { caption } = await json<{ caption: CaptionDetail }>(
      await createCaption({ token: author.token }, captionBody(videoId)),
    );
    for (let index = 0; index < 5; index += 1) {
      await call(
        `/v1/captions/${caption.id}/report`,
        { method: "POST", body: JSON.stringify({ reason: "wrong lyrics" }) },
        { anon: newAnon() },
      );
    }

    const edit = await call(
      `/v1/captions/${caption.id}`,
      {
        method: "PUT",
        body: captionBody(videoId, { segments: [{ start: 0, end: 1500, text: "New" }] }),
      },
      { token: author.token },
    );
    expect(edit.status).toBe(409);
    expect((await json<{ code: string }>(edit)).code).toBe("CAPTION_HIDDEN");

    const row = await env.DB.prepare(`SELECT status, reports FROM captions WHERE id = ?`)
      .bind(caption.id)
      .first<{ status: string; reports: number }>();
    expect(row).toEqual({ status: "hidden", reports: 5 });
  });

  test("auto-hide and edit-to-pending recompute author reputation", async () => {
    const author = await newGoogleActor();
    const videoId = newVideoId();
    const { caption } = await json<{ caption: CaptionDetail }>(
      await createCaption({ token: author.token }, captionBody(videoId)),
    );
    await call(
      `/v1/captions/${caption.id}/vote`,
      { method: "POST", body: JSON.stringify({ value: 1 }) },
      { anon: newAnon() },
    );
    const reputation = async () =>
      (
        await env.DB.prepare(`SELECT reputation FROM users WHERE id = ?`)
          .bind(author.id)
          .first<{ reputation: number }>()
      )?.reputation;
    expect(await reputation()).toBe(1);

    for (let index = 0; index < 5; index += 1) {
      await call(
        `/v1/captions/${caption.id}/report`,
        { method: "POST", body: JSON.stringify({ reason: "spam" }) },
        { anon: newAnon() },
      );
    }
    expect(await reputation()).toBe(0);

    const second = await newGoogleActor();
    const secondVideo = newVideoId();
    const created = await json<{ caption: CaptionDetail }>(
      await createCaption({ token: second.token }, captionBody(secondVideo)),
    );
    await call(
      `/v1/captions/${created.caption.id}/vote`,
      { method: "POST", body: JSON.stringify({ value: 1 }) },
      { anon: newAnon() },
    );
    const reputationOf = async (id: string) =>
      (
        await env.DB.prepare(`SELECT reputation FROM users WHERE id = ?`)
          .bind(id)
          .first<{ reputation: number }>()
      )?.reputation;
    expect(await reputationOf(second.id)).toBe(1);

    const fillerSegments = Array.from({ length: 20 }, (_, index) => ({
      start: index * 1_000,
      end: index * 1_000 + 900,
      text: `line ${index % 2}`,
    }));
    const edited = await call(
      `/v1/captions/${created.caption.id}`,
      { method: "PUT", body: captionBody(secondVideo, { segments: fillerSegments }) },
      { token: second.token },
    );
    expect(edited.status).toBe(200);
    expect((await json<{ caption: CaptionDetail }>(edited)).caption.status).toBe("pending");
    expect(await reputationOf(second.id)).toBe(0);
  });

  test("editing archives reports and lets the same reporter report again", async () => {
    const author = await newGoogleActor();
    const videoId = newVideoId();
    const reporter = newAnon();
    const { caption } = await json<{ caption: CaptionDetail }>(
      await createCaption({ token: author.token }, captionBody(videoId)),
    );
    const first = await call(
      `/v1/captions/${caption.id}/report`,
      { method: "POST", body: JSON.stringify({ reason: "wrong lyrics" }) },
      { anon: reporter },
    );
    expect((await json<{ reports: number }>(first)).reports).toBe(1);

    const edited = await call(
      `/v1/captions/${caption.id}`,
      {
        method: "PUT",
        body: captionBody(videoId, { title: "Edited", segments: makeSegments(4) }),
      },
      { token: author.token },
    );
    expect(edited.status).toBe(200);
    expect((await json<{ caption: CaptionDetail }>(edited)).caption.reports).toBe(0);

    const active = await env.DB.prepare(
      `SELECT COUNT(*) AS count FROM reports WHERE caption_id = ?`,
    )
      .bind(caption.id)
      .first<{ count: number }>();
    const archived = await env.DB.prepare(
      `SELECT COUNT(*) AS count FROM report_history WHERE caption_id = ?`,
    )
      .bind(caption.id)
      .first<{ count: number }>();
    expect(active?.count).toBe(0);
    expect(archived?.count).toBe(1);

    const again = await call(
      `/v1/captions/${caption.id}/report`,
      { method: "POST", body: JSON.stringify({ reason: "still wrong" }) },
      { anon: reporter },
    );
    expect(again.status).toBe(200);
    expect((await json<{ reports: number }>(again)).reports).toBe(1);
  });

  test("admin routes require a token", async () => {
    const response = await call("/v1/admin/queue");
    expect(response.status).toBe(401);
  });

  test("anonymous pending captions can be approved", async () => {
    const anon = newAnon();
    const videoId = newVideoId();
    const { caption } = await json<{ caption: CaptionDetail }>(
      await createCaption({ anon }, captionBody(videoId)),
    );

    const approved = await call(
      "/v1/admin/moderate",
      { method: "POST", body: JSON.stringify({ captionId: caption.id, action: "approve" }) },
      { admin: ADMIN_TOKEN },
    );
    expect(approved.status).toBe(200);
    expect((await json<{ caption: CaptionSummary }>(approved)).caption.status).toBe("published");

    const list = await json<CaptionsResponse>(await call(`/v1/captions?videoId=${videoId}`));
    expect(list.captions).toHaveLength(1);
  });
});

describe("leaderboard", () => {
  test("snapshot reflects upvotes received", async () => {
    const author = await newGoogleActor("Star Author");
    const videoId = newVideoId();
    const { caption } = await json<{ caption: CaptionDetail }>(
      await createCaption({ token: author.token }, captionBody(videoId)),
    );

    for (let index = 0; index < 2; index += 1) {
      await call(
        `/v1/captions/${caption.id}/vote`,
        { method: "POST", body: JSON.stringify({ value: 1 }) },
        { anon: newAnon() },
      );
    }

    const rebuild = await call(
      "/v1/admin/leaderboard/rebuild",
      { method: "POST" },
      { admin: ADMIN_TOKEN },
    );
    expect(rebuild.status).toBe(200);

    const board = await json<{
      entries: Array<{ userId: string; reputation: number; rank: number }>;
    }>(await call("/v1/leaderboard"));
    const entry = board.entries.find((item) => item.userId === author.id);
    expect(entry?.reputation).toBe(2);
    expect(entry?.rank).toBeGreaterThan(0);
  });
});
