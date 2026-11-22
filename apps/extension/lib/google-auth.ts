import { browser } from "wxt/browser";
import type { AuthTokenResponse } from "@yt-captions/shared";
import { apiUrl } from "./api-config";
import { requestApi } from "./api-core";
import { getAnonId, setAuthSession, type AuthSession } from "./identity";
import { ApiClientError } from "./api-client";

const encoder = new TextEncoder();

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function randomToken(bytes = 32): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(bytes)));
}

async function pkceChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(verifier));
  return base64Url(new Uint8Array(digest));
}

/**
 * Worker-mediated Google OAuth with PKCE:
 * extension → Worker /start → Google → Worker /callback → extension redirect,
 * then the one-time code is exchanged for a JWT. No client secret ships.
 */
export async function signInWithGoogle(): Promise<AuthSession> {
  if (browser.identity === undefined) {
    throw new ApiClientError("IDENTITY_UNAVAILABLE", "This browser does not support sign-in.");
  }

  const anonId = await getAnonId();
  const verifier = randomToken(48);
  const challenge = await pkceChallenge(verifier);
  const state = randomToken(16);
  const redirect = browser.identity.getRedirectURL("google");

  const start = new URL(apiUrl("/v1/auth/google/start"));
  start.searchParams.set("challenge", challenge);
  start.searchParams.set("state", state);
  start.searchParams.set("redirect", redirect);
  start.searchParams.set("anonId", anonId);

  let callback: string | undefined;
  try {
    callback = await browser.identity.launchWebAuthFlow({
      url: start.toString(),
      interactive: true,
    });
  } catch {
    throw new ApiClientError("SIGN_IN_CANCELLED", "Sign-in was cancelled.");
  }

  if (callback === undefined || callback === "") {
    throw new ApiClientError("SIGN_IN_CANCELLED", "Sign-in was cancelled.");
  }

  const result = new URL(callback);
  const failure = result.searchParams.get("error");
  if (failure !== null) throw new ApiClientError("SIGN_IN_FAILED", failure);
  if (result.searchParams.get("state") !== state) {
    throw new ApiClientError("SIGN_IN_FAILED", "The sign-in response did not match this request.");
  }

  const code = result.searchParams.get("code");
  if (code === null) throw new ApiClientError("SIGN_IN_FAILED", "Google returned no sign-in code.");

  const exchange = await requestApi<AuthTokenResponse>(apiUrl("/v1/auth/token"), {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ code, verifier }),
  });

  if (!exchange.ok) throw new ApiClientError(exchange.error.code, exchange.error.error);

  const session: AuthSession = {
    token: exchange.data.token,
    expiresAt: exchange.data.expiresAt,
    user: exchange.data.user,
  };
  await setAuthSession(session);
  return session;
}
