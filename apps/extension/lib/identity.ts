import { storage } from "wxt/utils/storage";
import type { AuthTokenResponse, UserProfile } from "@yt-captions/shared";
import { apiUrl } from "./api-config";

const anonCredentialStorage = storage.defineItem<AnonCredential | null>("local:anonCredential", {
  fallback: null,
});

/** Server-signed anonymous credential, stable across reloads. */
export interface AnonCredential {
  token: string;
  expiresAt: string;
  userId: string;
}

let pendingAnon: Promise<AnonCredential | null> | null = null;

export async function getAnonCredential(): Promise<AnonCredential | null> {
  const credential = await anonCredentialStorage.getValue();
  if (credential === null) return null;
  if (Date.parse(credential.expiresAt) <= Date.now()) {
    await anonCredentialStorage.setValue(null);
    return null;
  }
  return credential;
}

export async function ensureAnonCredential(): Promise<AnonCredential | null> {
  const existing = await getAnonCredential();
  if (existing !== null) return existing;

  pendingAnon ??= (async () => {
    try {
      const response = await fetch(apiUrl("/v1/auth/anon"), {
        method: "POST",
        headers: { Accept: "application/json" },
      });
      if (!response.ok) return null;
      const data = (await response.json()) as AuthTokenResponse;
      const credential: AnonCredential = {
        token: data.token,
        expiresAt: data.expiresAt,
        userId: data.user.id,
      };
      await anonCredentialStorage.setValue(credential);
      return credential;
    } catch {
      return null;
    } finally {
      pendingAnon = null;
    }
  })();

  return pendingAnon;
}

export async function clearAnonCredential(): Promise<void> {
  await anonCredentialStorage.setValue(null);
}

export interface AuthSession {
  token: string;
  expiresAt: string;
  user: UserProfile;
}

export const authStorage = storage.defineItem<AuthSession | null>("local:auth", {
  fallback: null,
});

export async function getAuthSession(): Promise<AuthSession | null> {
  const session = await authStorage.getValue();
  if (session === null) return null;
  if (Date.parse(session.expiresAt) <= Date.now()) {
    await authStorage.setValue(null);
    return null;
  }
  return session;
}

export async function setAuthSession(session: AuthSession): Promise<void> {
  await authStorage.setValue(session);
}

export async function clearAuthSession(): Promise<void> {
  await authStorage.setValue(null);
}

export function watchAuth(callback: (session: AuthSession | null) => void): () => void {
  return authStorage.watch((value) => callback(value));
}
