import type { AuthTokenResponse } from "@yt-captions/shared";
import type { Env } from "../types";
import { ApiError, invalid, unauthorized, unavailable } from "../lib/errors";
import { base64UrlDecode, randomToken, sha256Base64Url, sha256Hex } from "../lib/crypto";
import { jwtSecret, signJwt } from "../lib/jwt";
import { consumeAuthCode, consumeOAuthState, insertAuthCode, insertOAuthState } from "../db/oauth";
import {
  createAnonUser,
  findUserById,
  getOrCreateGoogleUser,
  mergeAnonIntoGoogle,
  toUserProfile,
} from "../db/users";

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_CERTS_URL = "https://www.googleapis.com/oauth2/v3/certs";
const STATE_TTL_MS = 10 * 60 * 1_000;
const CODE_TTL_MS = 2 * 60 * 1_000;

interface GoogleIdToken {
  sub: string;
  email?: string;
  name?: string;
  iss: string;
  aud: string;
  exp: number;
}

interface GoogleJwk {
  kid: string;
  kty: string;
  n: string;
  e: string;
  alg?: string;
  use?: string;
}

let certCache: { keys: GoogleJwk[]; expiresAt: number } | null = null;

async function googleKeys(): Promise<GoogleJwk[]> {
  if (certCache !== null && certCache.expiresAt > Date.now()) return certCache.keys;
  const response = await fetch(GOOGLE_CERTS_URL, {
    headers: { accept: "application/json" },
  });
  if (!response.ok)
    throw unavailable("Could not reach Google's signing keys.", "GOOGLE_UNAVAILABLE");
  const body = (await response.json()) as { keys?: GoogleJwk[] };
  const keys = body.keys ?? [];
  certCache = { keys, expiresAt: Date.now() + 60 * 60 * 1_000 };
  return keys;
}

function decodeJsonPart<T>(part: string): T {
  return JSON.parse(new TextDecoder().decode(base64UrlDecode(part))) as T;
}

/** Verifies a Google ID token's RS256 signature against Google's JWKS. */
async function verifyGoogleIdToken(idToken: string, clientId: string): Promise<GoogleIdToken> {
  const parts = idToken.split(".");
  if (parts.length !== 3) throw unauthorized("Malformed Google identity token.");
  const [headerPart, payloadPart, signaturePart] = parts as [string, string, string];

  let header: { alg?: string; kid?: string };
  try {
    header = decodeJsonPart<{ alg?: string; kid?: string }>(headerPart);
  } catch {
    throw unauthorized("Malformed Google identity token.");
  }
  if (header.alg !== "RS256" || header.kid === undefined) {
    throw unauthorized("Unsupported Google identity token.");
  }

  const jwk = (await googleKeys()).find((key) => key.kid === header.kid);
  if (jwk === undefined) {
    certCache = null;
    throw unauthorized("Unknown Google signing key.");
  }

  const key = await crypto.subtle.importKey(
    "jwk",
    { kty: "RSA", n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const valid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    base64UrlDecode(signaturePart),
    new TextEncoder().encode(`${headerPart}.${payloadPart}`),
  );
  if (!valid) throw unauthorized("Invalid Google identity token.");

  const payload = (() => {
    try {
      return decodeJsonPart<GoogleIdToken>(payloadPart);
    } catch {
      throw unauthorized("Malformed Google identity token.");
    }
  })();
  const nowSeconds = Math.floor(Date.now() / 1_000);
  if (payload.aud !== clientId) throw unauthorized("Google token audience mismatch.");
  if (!["accounts.google.com", "https://accounts.google.com"].includes(payload.iss)) {
    throw unauthorized("Google token issuer mismatch.");
  }
  if (typeof payload.exp !== "number" || payload.exp <= nowSeconds) {
    throw unauthorized("Google token expired.");
  }
  if (typeof payload.sub !== "string" || payload.sub === "") {
    throw unauthorized("Google token has no subject.");
  }
  return payload;
}

function extensionRedirect(value: string, env: Env): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw invalid("Invalid extension redirect URL.");
  }

  const isLocalDev =
    (env.ENVIRONMENT === "development" || env.ENVIRONMENT === undefined) &&
    (url.hostname === "localhost" || url.hostname === "127.0.0.1");
  if (url.protocol !== "https:" && !isLocalDev) {
    throw invalid("Invalid extension redirect URL.");
  }

  const configured = (env.EXTENSION_REDIRECT_ORIGINS ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry !== "")
    .map((entry) => {
      try {
        return new URL(entry).origin;
      } catch {
        return "";
      }
    });
  const exactConfigured = configured.includes(url.origin);
  if (!exactConfigured && !(isLocalDev && url.protocol === "http:")) {
    throw invalid("Only configured extension callback URLs are allowed.");
  }
  return url.toString();
}

function callbackUrl(env: Env, requestUrl: string): string {
  return env.GOOGLE_REDIRECT_URI ?? new URL("/v1/auth/google/callback", requestUrl).toString();
}

export interface StartAuthInput {
  challenge: string;
  state: string;
  redirect: string;
}

export async function startGoogleAuth(
  env: Env,
  requestUrl: string,
  input: StartAuthInput,
): Promise<string> {
  if (env.GOOGLE_CLIENT_ID === undefined) {
    throw unavailable("Google sign-in is not configured.", "AUTH_NOT_CONFIGURED");
  }
  if (!/^[A-Za-z0-9_-]{20,128}$/.test(input.challenge)) throw invalid("Invalid PKCE challenge.");
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(input.state)) throw invalid("Invalid OAuth state.");

  const redirect = extensionRedirect(input.redirect, env);
  const verifier = randomToken(48);
  const googleChallenge = await sha256Base64Url(verifier);
  const now = Date.now();

  await insertOAuthState(env.DB, {
    state: input.state,
    challenge: input.challenge,
    verifier,
    redirect_uri: redirect,
    anon_id: null,
    created_at: new Date(now).toISOString(),
    expires_at: new Date(now + STATE_TTL_MS).toISOString(),
  });

  const url = new URL(GOOGLE_AUTH_URL);
  url.searchParams.set("client_id", env.GOOGLE_CLIENT_ID);
  url.searchParams.set("redirect_uri", callbackUrl(env, requestUrl));
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("state", input.state);
  url.searchParams.set("code_challenge", googleChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("access_type", "online");
  url.searchParams.set("prompt", "select_account");
  return url.toString();
}

/** Handles Google's redirect, links identities, and returns the extension callback. */
export async function finishGoogleAuth(
  env: Env,
  requestUrl: string,
  code: string,
  state: string,
): Promise<string> {
  if (env.GOOGLE_CLIENT_ID === undefined || env.GOOGLE_CLIENT_SECRET === undefined) {
    throw unavailable("Google sign-in is not configured.", "AUTH_NOT_CONFIGURED");
  }

  const now = new Date().toISOString();
  const pending = await consumeOAuthState(env.DB, state, now);
  if (pending === null) throw invalid("This sign-in link expired. Try again.");

  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      code,
      grant_type: "authorization_code",
      redirect_uri: callbackUrl(env, requestUrl),
      code_verifier: pending.verifier,
    }),
  });

  if (!response.ok) {
    throw unauthorized("Google rejected the sign-in. Try again.");
  }

  const tokens = (await response.json()) as { id_token?: string };
  if (tokens.id_token === undefined) throw unauthorized("Google returned no identity token.");

  const identity = await verifyGoogleIdToken(tokens.id_token, env.GOOGLE_CLIENT_ID);
  const user = await getOrCreateGoogleUser(
    env.DB,
    identity.sub,
    identity.name ?? identity.email ?? null,
  );

  const oneTimeCode = randomToken(32);
  const codeHash = await sha256Hex(oneTimeCode);
  await insertAuthCode(env.DB, {
    code_hash: codeHash,
    user_id: user.id,
    challenge: pending.challenge,
    created_at: now,
    expires_at: new Date(Date.now() + CODE_TTL_MS).toISOString(),
  });

  const redirect = new URL(pending.redirect_uri);
  redirect.searchParams.set("code", oneTimeCode);
  redirect.searchParams.set("state", state);
  return redirect.toString();
}

export async function exchangeAuthCode(
  env: Env,
  input: { code: string; verifier: string },
  anonUserId?: string,
): Promise<AuthTokenResponse> {
  const secret = jwtSecret(env.JWT_SECRET);
  const now = new Date().toISOString();
  const codeHash = await sha256Hex(input.code);
  const challenge = await sha256Base64Url(input.verifier);
  const row = await consumeAuthCode(env.DB, codeHash, challenge, now);
  if (row === null) throw unauthorized("This sign-in code is invalid or expired.");

  let user = await findUserById(env.DB, row.user_id);
  if (user === null) throw new ApiError(401, "UNAUTHORIZED", "Unknown account.");

  if (user.kind === "google" && anonUserId !== undefined && anonUserId !== user.id) {
    user = await mergeAnonIntoGoogle(env.DB, anonUserId, user);
  }

  const ttl = Number(env.JWT_TTL_SECONDS ?? 7 * 24 * 60 * 60);
  const { token, expiresAt } = await signJwt(
    { sub: user.id, kind: user.kind },
    secret,
    Number.isFinite(ttl) && ttl > 0 ? ttl : 7 * 24 * 60 * 60,
  );

  return { token, expiresAt, user: toUserProfile(user) };
}

/** Issues a server-signed anonymous credential backed by a new user row. */
export async function createAnonymousSession(env: Env): Promise<AuthTokenResponse> {
  const secret = jwtSecret(env.JWT_SECRET);
  const user = await createAnonUser(env.DB);
  const ttl = Number(env.ANON_TTL_SECONDS ?? 365 * 24 * 60 * 60);
  const { token, expiresAt } = await signJwt(
    { sub: user.id, kind: "anon" },
    secret,
    Number.isFinite(ttl) && ttl > 0 ? ttl : 365 * 24 * 60 * 60,
  );
  return { token, expiresAt, user: toUserProfile(user) };
}
