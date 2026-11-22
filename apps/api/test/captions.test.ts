import { describe, expect, test } from "vitest";
import type { CaptionDetail, CaptionSummary, CaptionsResponse } from "@yt-captions/shared";
import {
  call,
  captionBody,
  createCaption,
  makeSegments,
  newAnon,
  newGoogleActor,
  newVideoId,
} from "./helpers";

async function body<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

describe("health", () => {
  test("reports the D1 connection", async () => {
    const response = await call("/v1/health");
    expect(response.status).toBe(200);
    const payload = await body<{ ok: boolean; database: string; environment: string }>(response);
    expect(payload.ok).toBe(true);
    expect(payload.database).toBe("ok");
    expect(payload.environment).toBe("development");
  });
});

describe("caption authoring", () => {
  test("anonymous submissions are pending and private until approved", async () => {
    const anon = newAnon();
    const videoId = newVideoId();

    const created = await createCaption({ anon }, captionBody(videoId));
    expect(created.status).toBe(201);
    const { caption } = await body<{ caption: CaptionDetail }>(created);
    expect(caption.status).toBe("pending");
    expect(caption.mine).toBe(true);
    expect(caption.segments).toHaveLength(3);

    // The author can read it; the public list cannot.
    const own = await call(`/v1/captions/${caption.id}`, {}, { anon });
    expect(own.status).toBe(200);

    const list = await call(`/v1/captions?videoId=${videoId}`);
    expect((await body<CaptionsResponse>(list)).captions).toHaveLength(0);

    const stranger = await call(`/v1/captions/${caption.id}`, {}, { anon: newAnon() });
    expect(stranger.status).toBe(404);

    // A different signed-in user is still not allowed to read a pending caption.
    const googleStranger = await newGoogleActor("Stranger");
    const signedIn = await call(`/v1/captions/${caption.id}`, {}, { token: googleStranger.token });
    expect(signedIn.status).toBe(404);
  });

  test("Google authors publish directly and appear in the list", async () => {
    const author = await newGoogleActor();
    const videoId = newVideoId();

    const created = await createCaption({ token: author.token }, captionBody(videoId));
    expect(created.status).toBe(201);
    const { caption } = await body<{ caption: CaptionDetail }>(created);
    expect(caption.status).toBe("published");

    const list = await call(`/v1/captions?videoId=${videoId}`, {}, { token: author.token });
    const payload = await body<CaptionsResponse>(list);
    expect(payload.captions).toHaveLength(1);
    expect(payload.captions[0]?.id).toBe(caption.id);
    expect(payload.captions[0]?.mine).toBe(true);
  });

  test("rejects duplicate payloads for the same video and language", async () => {
    const author = await newGoogleActor();
    const videoId = newVideoId();
    const payload = captionBody(videoId);

    expect((await createCaption({ token: author.token }, payload)).status).toBe(201);
    const duplicate = await createCaption({ token: author.token }, payload);
    expect(duplicate.status).toBe(409);
    const error = await body<{ code: string }>(duplicate);
    expect(["CAPTION_EXISTS", "DUPLICATE_CAPTION"]).toContain(error.code);
  });

  test("a second author cannot submit an identical caption", async () => {
    const first = await newGoogleActor();
    const second = await newGoogleActor();
    const videoId = newVideoId();
    const payload = captionBody(videoId);

    expect((await createCaption({ token: first.token }, payload)).status).toBe(201);
    const duplicate = await createCaption({ token: second.token }, payload);
    expect(duplicate.status).toBe(409);
    expect((await body<{ code: string }>(duplicate)).code).toBe("DUPLICATE_CAPTION");
  });

  test("validates language, timing and video ids", async () => {
    const anon = newAnon();
    const videoId = newVideoId();

    const unsupported = await createCaption({ anon }, captionBody(videoId, { language: "xx" }));
    expect(unsupported.status).toBe(400);

    const overlap = await createCaption(
      { anon },
      captionBody(videoId, {
        segments: [
          { start: 0, end: 2_000, text: "one" },
          { start: 1_000, end: 3_000, text: "two" },
        ],
      }),
    );
    expect(overlap.status).toBe(400);
    expect((await body<{ code: string }>(overlap)).code).toBe("INVALID_REQUEST");

    const short = await createCaption(
      { anon },
      captionBody(videoId, { segments: [{ start: 0, end: 100, text: "too short" }] }),
    );
    expect(short.status).toBe(400);

    const badVideo = await createCaption({ anon }, captionBody("nope"));
    expect(badVideo.status).toBe(400);
  });

  test("owners can edit and delete; strangers cannot", async () => {
    const owner = await newGoogleActor();
    const stranger = await newGoogleActor();
    const videoId = newVideoId();

    const created = await createCaption({ token: owner.token }, captionBody(videoId));
    const { caption } = await body<{ caption: CaptionDetail }>(created);

    const forbidden = await call(
      `/v1/captions/${caption.id}`,
      { method: "PUT", body: JSON.stringify({ segments: makeSegments(2) }) },
      { token: stranger.token },
    );
    expect(forbidden.status).toBe(403);

    const updated = await call(
      `/v1/captions/${caption.id}`,
      { method: "PUT", body: JSON.stringify({ title: "Better", segments: makeSegments(2) }) },
      { token: owner.token },
    );
    expect(updated.status).toBe(200);
    const updatedCaption = (await body<{ caption: CaptionDetail }>(updated)).caption;
    expect(updatedCaption.title).toBe("Better");
    expect(updatedCaption.lineCount).toBe(2);

    const deleted = await call(
      `/v1/captions/${caption.id}`,
      { method: "DELETE" },
      { token: owner.token },
    );
    expect(deleted.status).toBe(200);

    const gone = await call(`/v1/captions/${caption.id}`, {}, { token: owner.token });
    expect(gone.status).toBe(404);

    const list = await call(`/v1/captions?videoId=${videoId}`);
    expect((await body<CaptionsResponse>(list)).captions).toHaveLength(0);
  });

  test("lists languages with published captions", async () => {
    const author = await newGoogleActor();
    const videoId = newVideoId();
    await createCaption({ token: author.token }, captionBody(videoId, { language: "en" }));

    const response = await call(`/v1/videos/${videoId}/languages`);
    expect(response.status).toBe(200);
    expect((await body<{ languages: string[] }>(response)).languages).toEqual(["en"]);
  });

  test("returns only published captions ordered by score", async () => {
    const first = await newGoogleActor("First");
    const second = await newGoogleActor("Second");
    const videoId = newVideoId();

    const a = await body<{ caption: CaptionDetail }>(
      await createCaption({ token: first.token }, captionBody(videoId, { title: "A" })),
    );
    const b = await body<{ caption: CaptionDetail }>(
      await createCaption(
        { token: second.token },
        captionBody(videoId, { title: "B", segments: makeSegments(4) }),
      ),
    );

    const voter = newAnon();
    await call(
      `/v1/captions/${b.caption.id}/vote`,
      { method: "POST", body: JSON.stringify({ value: 1 }) },
      { anon: voter },
    );

    const list = await body<CaptionsResponse>(
      await call(`/v1/captions?videoId=${videoId}`, {}, { anon: voter }),
    );
    expect(list.captions.map((item: CaptionSummary) => item.title)).toEqual(["B", "A"]);
    expect(list.captions[0]?.score).toBe(1);
    expect(list.captions[0]?.myVote).toBe(1);
    expect(list.captions[1]?.myVote).toBeNull();
    expect(a.caption.id).not.toBe(b.caption.id);
  });

  test("enforces the hourly submit quota", async () => {
    const anon = newAnon();
    for (let index = 0; index < 5; index += 1) {
      const response = await createCaption({ anon }, captionBody(newVideoId()));
      expect(response.status).toBe(201);
    }
    const blocked = await createCaption({ anon }, captionBody(newVideoId()));
    expect(blocked.status).toBe(429);
    expect((await body<{ code: string }>(blocked)).code).toBe("RATE_LIMITED");
  });

  test("requires an identity for writes", async () => {
    const response = await call("/v1/captions", {
      method: "POST",
      body: captionBody(newVideoId()),
    });
    expect(response.status).toBe(401);
  });
});
