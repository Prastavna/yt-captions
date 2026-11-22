import { ApiError } from "./errors";

/**
 * Minimal HS256 JWT implementation on WebCrypto. No dependency: the payload is
 * small and fixed (sub/kind/iat/exp), and Workers already have everything.
 */

export interface JwtClaims {
  sub: string;
  kind: "anon" | "google";
  iat: number;
  exp: number;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function base64UrlDecode(value: string): Uint8Array {
  const padded = value
    .replaceAll("-", "+")
    .replaceAll("_", "/")
    .padEnd(Math.ceil(value.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

export async function signJwt(
  claims: Omit<JwtClaims, "iat" | "exp">,
  secret: string,
  ttlSeconds: number,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<{ token: string; expiresAt: string }> {
  const header = base64UrlEncode(encoder.encode(JSON.stringify({ alg: "HS256", typ: "JWT" })));
  const payload: JwtClaims = {
    ...claims,
    iat: nowSeconds,
    exp: nowSeconds + ttlSeconds,
  };
  const body = base64UrlEncode(encoder.encode(JSON.stringify(payload)));
  const signingInput = `${header}.${body}`;
  const signature = await crypto.subtle.sign(
    "HMAC",
    await hmacKey(secret),
    encoder.encode(signingInput),
  );

  return {
    token: `${signingInput}.${base64UrlEncode(new Uint8Array(signature))}`,
    expiresAt: new Date(payload.exp * 1_000).toISOString(),
  };
}

export async function verifyJwt(token: string, secret: string): Promise<JwtClaims> {
  const parts = token.split(".");
  if (parts.length !== 3) throw new ApiError(401, "INVALID_TOKEN", "Malformed session token.");

  const [header, body, signature] = parts as [string, string, string];
  const valid = await crypto.subtle.verify(
    "HMAC",
    await hmacKey(secret),
    base64UrlDecode(signature),
    encoder.encode(`${header}.${body}`),
  );
  if (!valid) throw new ApiError(401, "INVALID_TOKEN", "Invalid session token.");

  let claims: JwtClaims;
  try {
    claims = JSON.parse(decoder.decode(base64UrlDecode(body))) as JwtClaims;
  } catch {
    throw new ApiError(401, "INVALID_TOKEN", "Malformed session token.");
  }

  if (typeof claims.sub !== "string" || typeof claims.exp !== "number") {
    throw new ApiError(401, "INVALID_TOKEN", "Malformed session token.");
  }
  if (claims.exp * 1_000 <= Date.now()) {
    throw new ApiError(401, "TOKEN_EXPIRED", "Session expired. Sign in again.");
  }

  return claims;
}

export function jwtSecret(secret: string | undefined): string {
  if (secret === undefined || secret.length < 16) {
    throw new ApiError(500, "AUTH_NOT_CONFIGURED", "JWT_SECRET is not configured.");
  }
  return secret;
}
