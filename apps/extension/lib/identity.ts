import { storage } from "wxt/utils/storage";
import type { UserProfile } from "@yt-captions/shared";

const anonIdStorage = storage.defineItem<string>("local:anonId", { fallback: "" });

let pendingAnonId: Promise<string> | null = null;

/** Client-generated identity, stable across reloads and devices. */
export function getAnonId(): Promise<string> {
  pendingAnonId ??= (async () => {
    const existing = await anonIdStorage.getValue();
    if (existing !== "") return existing;
    const created = crypto.randomUUID();
    await anonIdStorage.setValue(created);
    return created;
  })();

  return pendingAnonId;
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
