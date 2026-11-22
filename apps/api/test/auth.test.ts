import { describe, expect, test } from "vitest";
import { env } from "cloudflare:test";
import type { UserProfile } from "@yt-captions/shared";
import { signJwt } from "../src/lib/jwt";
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

  test("malformed anonymous ids are rejected", async () => {
    const response = await call("/v1/me", {}, { anon: "not-a-uuid" });
    expect(response.status).toBe(400);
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

  test("only extension callback URLs are accepted", async () => {
    const response = await call(
      `/v1/auth/google/start?challenge=${CHALLENGE}&state=abcdefgh12345678&redirect=${encodeURIComponent(
        "https://evil.example.com/callback",
      )}`,
      { redirect: "manual" },
    );
    expect(response.status).toBe(400);
  });

  test("one-time codes cannot be guessed", async () => {
    const response = await call("/v1/auth/token", {
      method: "POST",
      body: JSON.stringify({ code: "not-a-real-code", verifier: "b".repeat(43) }),
    });
    expect(response.status).toBe(401);
  });
});
