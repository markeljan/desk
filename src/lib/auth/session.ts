import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Minimal GitHub OAuth session (no extra deps): an HMAC-signed, httpOnly cookie
 * carrying the GitHub login. Whether a session unlocks the *live* desk is decided
 * per request against the allowlist, so editing DESK_LIVE_GITHUB_LOGINS takes
 * effect immediately without re-login.
 */

export const SESSION_COOKIE = "desk_session";
export const OAUTH_STATE_COOKIE = "desk_oauth_state";
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;

const DEFAULT_LIVE_LOGINS = ["markeljan", "siddarth17"];
const DEV_SECRET = "desk-dev-auth-secret-not-for-production";

export interface DeskSessionUser {
  login: string;
  name: string | null;
  avatarUrl: string | null;
}

interface SessionPayload extends DeskSessionUser {
  exp: number;
}

export interface AuthConfig {
  githubClientId: string;
  githubClientSecret: string;
  authSecret: string;
  /** Lower-cased GitHub logins allowed to run the live demo. */
  liveLogins: string[];
  /** true when GitHub OAuth is wired up. */
  configured: boolean;
  /**
   * true when unauthenticated requests must be held in safe fallback mode.
   * Always on in Vercel deployments; opt in locally with DESK_REQUIRE_LOGIN=true.
   */
  enforced: boolean;
}

export function getAuthConfig(): AuthConfig {
  const githubClientId = (process.env.GITHUB_CLIENT_ID ?? "").trim();
  const githubClientSecret = (process.env.GITHUB_CLIENT_SECRET ?? "").trim();
  const onVercel = process.env.VERCEL === "1";
  const rawSecret = (process.env.AUTH_SECRET ?? "").trim();
  // Never sign production sessions with a well-known secret.
  const authSecret = rawSecret || (onVercel ? "" : DEV_SECRET);
  const liveLogins = (process.env.DESK_LIVE_GITHUB_LOGINS ?? DEFAULT_LIVE_LOGINS.join(","))
    .split(",")
    .map((login) => login.trim().toLowerCase())
    .filter(Boolean);
  const configured = Boolean(githubClientId && githubClientSecret && authSecret);
  const enforced =
    onVercel || (process.env.DESK_REQUIRE_LOGIN ?? "").toLowerCase() === "true" || Boolean(githubClientId);
  return { githubClientId, githubClientSecret, authSecret, liveLogins, configured, enforced };
}

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}

function sign(value: string, secret: string): string {
  return createHmac("sha256", secret).update(value).digest("base64url");
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

export function encodeSession(user: DeskSessionUser, secret = getAuthConfig().authSecret): string {
  if (!secret) throw new Error("AUTH_SECRET is not configured.");
  const payload: SessionPayload = { ...user, exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS };
  const body = b64url(JSON.stringify(payload));
  return `${body}.${sign(body, secret)}`;
}

export function decodeSession(token: string | undefined | null, secret = getAuthConfig().authSecret): DeskSessionUser | null {
  if (!token || !secret) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig || !safeEqual(sig, sign(body, secret))) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Partial<SessionPayload>;
    if (typeof payload.login !== "string" || typeof payload.exp !== "number") return null;
    if (payload.exp * 1000 < Date.now()) return null;
    return { login: payload.login, name: payload.name ?? null, avatarUrl: payload.avatarUrl ?? null };
  } catch {
    return null;
  }
}

export function isLiveLogin(login: string | null | undefined, config = getAuthConfig()): boolean {
  return Boolean(login) && config.liveLogins.includes(String(login).toLowerCase());
}

export function readCookie(cookieHeader: string | null | undefined, name: string): string | undefined {
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return undefined;
}

export function cookieAttributes(maxAgeSeconds: number, secure: boolean): string {
  return `Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure ? "; Secure" : ""}`;
}

export function randomState(): string {
  return randomBytes(24).toString("base64url");
}

/** Proof attached to the control plane's own loopback fetches so they keep the caller's live access. */
export function internalLiveToken(secret = getAuthConfig().authSecret): string | null {
  return secret ? sign("desk-live-internal:v1", secret) : null;
}

export function isValidInternalLiveToken(token: string | null | undefined): boolean {
  const expected = internalLiveToken();
  return Boolean(token && expected && safeEqual(token, expected));
}
