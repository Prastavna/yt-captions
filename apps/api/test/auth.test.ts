import { describe, expect, test } from "vitest";
import { env } from "cloudflare:test";
import type { UserProfile } from "@yt-captions/shared";
import { signJwt } from "../src/lib/jwt";
import { sha256Base64Url, sha256Hex } from "../src/lib/crypto";
import { insertAuthCode } from "../src/db/oauth";
import { exchangeAuthCode } from "../src/services/auth";
import { call, newAnon, newGoogleActor } from "./helpers";

async function json<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

const CHALLENGE = "A".repeat(43);

describe("session tokens", () => {
  test("a signed token identifies its user", async () => {
    const actor = await newGoogleActor("Token User");
    const response = await call("/v1/me", {}, { token: actor.token });
    expect(response.status).toBe(200);
    expect((await json<{ user: UserProfile }>(response)).user.id).toBe(actor.id);
  });

  test("tampered and expired tokens are rejected", async () => {
    const actor = await newGoogleActor();
    const tampered = `${actor.token.slice(0, -2)}xx`;
    expect((await call("/v1/me", {}, { token: tampered })).status).toBe(401);

    const { token: expired } = await signJwt(
      { sub: actor.id, kind: "google" },
      env.JWT_SECRET ?? "test-secret-that-is-long-enough",
      -10,
    );
    const response = await call("/v1/me", {}, { token: expired });
    expect(response.status).toBe(401);
    expect((await json<{ code: string }>(response)).code).toBe("TOKEN_EXPIRED");
  });

  test("malformed anonymous credentials are rejected", async () => {
    const response = await call("/v1/me", {
      headers: { "X-Anon-Token": "not-a-signed-token" },
    });
    expect(response.status).toBe(401);
  });

  test("raw client-chosen anonymous ids do not authenticate", async () => {
    const response = await call("/v1/me", {
      headers: { "X-Anon-Id": newAnon() },
    });
    expect(response.status).toBe(401);
  });

  test("the anonymous endpoint issues a signed credential", async () => {
    const response = await call("/v1/auth/anon", { method: "POST" });
    expect(response.status).toBe(200);
    const body = await json<{ token: string; user: UserProfile }>(response);
    expect(body.user.kind).toBe("anon");
    expect(body.token.split(".")).toHaveLength(3);

    const me = await call("/v1/me", {
      headers: { "X-Anon-Token": body.token },
    });
    expect(me.status).toBe(200);
    expect((await json<{ user: UserProfile }>(me)).user.id).toBe(body.user.id);
  });

  test("anonymous credential creation is limited per IP", async () => {
    const headers = { "cf-connecting-ip": "198.51.100.77" };
    let status = 200;
    for (let index = 0; index < 11; index += 1) {
      const response = await call("/v1/auth/anon", { method: "POST", headers });
      status = response.status;
      if (status !== 200) break;
    }
    expect(status).toBe(429);
  });

  test("anonymous users get a stable profile", async () => {
    const anon = newAnon();
    const first = await json<{ user: UserProfile }>(await call("/v1/me", {}, { anon }));
    const second = await json<{ user: UserProfile }>(await call("/v1/me", {}, { anon }));
    expect(first.user.id).toBe(second.user.id);
    expect(first.user.kind).toBe("anon");
  });
});

describe("google sign-in", () => {
  test("start redirects to Google with PKCE", async () => {
    const response = await call(
      `/v1/auth/google/start?challenge=${CHALLENGE}&state=abcdefgh12345678&redirect=${encodeURIComponent(
        "https://abcdef.chromiumapp.org/",
      )}`,
      { redirect: "manual" },
    );
    expect(response.status).toBe(302);
    const location = new URL(response.headers.get("location") ?? "");
    expect(location.origin).toBe("https://accounts.google.com");
    expect(location.searchParams.get("code_challenge_method")).toBe("S256");
    expect(location.searchParams.get("state")).toBe("abcdefgh12345678");
  });

  test("only configured extension callback origins are accepted", async () => {
    const response = await call(
      `/v1/auth/google/start?challenge=${CHALLENGE}&state=abcdefgh12345678&redirect=${encodeURIComponent(
        "https://evil.example.com/callback",
      )}`,
      { redirect: "manual" },
    );
    expect(response.status).toBe(400);

    const otherExtension = await call(
      `/v1/auth/google/start?challenge=${CHALLENGE}&state=abcdefgh12345678&redirect=${encodeURIComponent(
        "https://attacker.chromiumapp.org/callback",
      )}`,
      { redirect: "manual" },
    );
    expect(otherExtension.status).toBe(400);
  });

  test("oversized JSON bodies are rejected before parsing", async () => {
    const response = await call("/v1/auth/token", {
      method: "POST",
      body: JSON.stringify({ code: "x".repeat(400_000), verifier: "b".repeat(43) }),
    });
    expect(response.status).toBe(413);
    expect((await json<{ code: string }>(response)).code).toBe("PAYLOAD_TOO_LARGE");
  });

  test("one-time codes cannot be guessed", async () => {
    const response = await call("/v1/auth/token", {
      method: "POST",
      body: JSON.stringify({ code: "not-a-real-code", verifier: "b".repeat(43) }),
    });
    expect(response.status).toBe(401);
  });

  test("a wrong PKCE verifier does not burn the one-time code", async () => {
    const actor = await newGoogleActor();
    const code = "valid-one-time-code-value";
    const verifier = "v".repeat(43);
    const challenge = await sha256Base64Url(verifier);
    const timestamp = new Date().toISOString();
    await insertAuthCode(env.DB, {
      code_hash: await sha256Hex(code),
      user_id: actor.id,
      challenge,
      created_at: timestamp,
      expires_at: new Date(Date.now() + 60_000).toISOString(),
    });

    await expect(exchangeAuthCode(env, { code, verifier: "w".repeat(43) })).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    const exchanged = await exchangeAuthCode(env, { code, verifier });
    expect(exchanged.user.id).toBe(actor.id);
  });
});
