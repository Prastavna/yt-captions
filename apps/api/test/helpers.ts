import { env, SELF } from "cloudflare:test";
import { ANON_TOKEN_HEADER, type CaptionSegment } from "@yt-captions/shared";
import { signJwt } from "../src/lib/jwt";
import { getOrCreateAnonUser, getOrCreateGoogleUser } from "../src/db/users";

export const BASE = "https://api.test";
export const ADMIN_TOKEN = "test-admin-token";

export interface Actor {
  anon?: string;
  token?: string;
  admin?: string;
}

export async function call(
  path: string,
  init: RequestInit = {},
  actor: Actor = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  if (actor.anon !== undefined) {
    const user = await getOrCreateAnonUser(env.DB, actor.anon);
    const { token } = await signJwt(
      { sub: user.id, kind: "anon" },
      env.JWT_SECRET ?? "test-secret-that-is-long-enough",
      3_600,
    );
    headers.set(ANON_TOKEN_HEADER, token);
  }
  if (actor.token !== undefined) headers.set("Authorization", `Bearer ${actor.token}`);
  if (actor.admin !== undefined) headers.set("X-Admin-Token", actor.admin);
  if (!headers.has("cf-connecting-ip")) {
    const ip =
      actor.anon !== undefined
        ? `anon-${actor.anon}`
        : actor.token !== undefined
          ? `user-${actor.token.slice(-16)}`
          : `call-${crypto.randomUUID()}`;
    headers.set("cf-connecting-ip", ip);
  }

  return SELF.fetch(`${BASE}${path}`, { ...init, headers });
}

export function newAnon(): string {
  return crypto.randomUUID();
}

/** Unique 11-character YouTube-shaped id per call. */
export function newVideoId(): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-";
  const bytes = crypto.getRandomValues(new Uint8Array(11));
  return [...bytes].map((byte) => alphabet[byte % alphabet.length]).join("");
}

export function makeSegments(count = 3): CaptionSegment[] {
  return Array.from({ length: count }, (_, index) => ({
    start: index * 2_000,
    end: index * 2_000 + 1_500,
    text: `Line ${index + 1}`,
  }));
}

export function captionBody(
  videoId: string,
  overrides: Partial<{
    language: string;
    title: string;
    segments: CaptionSegment[];
  }> = {},
): string {
  return JSON.stringify({
    videoId,
    language: overrides.language ?? "en",
    title: overrides.title ?? "Test caption",
    segments: overrides.segments ?? makeSegments(),
  });
}

export interface GoogleActor extends Actor {
  id: string;
  token: string;
}

let googleCounter = 0;

/** Creates a Google-backed user directly and mints a valid extension JWT. */
export async function newGoogleActor(name = "Author"): Promise<GoogleActor> {
  googleCounter += 1;
  const googleId = `google-${googleCounter}-${crypto.randomUUID()}`;
  const user = await getOrCreateGoogleUser(env.DB, googleId, name);
  const { token } = await signJwt(
    { sub: user.id, kind: "google" },
    env.JWT_SECRET ?? "test-secret-that-is-long-enough",
    3_600,
  );
  return { id: user.id, token };
}

export async function createCaption(actor: Actor, body: string): Promise<Response> {
  return call("/v1/captions", { method: "POST", body }, actor);
}
