import { AsyncLocalStorage } from "node:async_hooks";
import { timingSafeEqual } from "node:crypto";
import {
  SESSION_COOKIE,
  decodeSession,
  getAuthConfig,
  isLiveLogin,
  isValidInternalLiveToken,
  readCookie,
  type DeskSessionUser,
} from "./session";

/**
 * Request-scoped access mode.
 *
 * - `live`  — allowlisted GitHub operators (and authenticated Coder MCP workspaces)
 *             reach MongoDB Atlas, Cognee, Claude, Coder and You.com.
 * - `guest` — everyone else runs fully in safe fallback / local mode: in-memory
 *             store, local graph memory, deterministic agents, paper brokerage,
 *             and no secret ever leaves `getEnv()`.
 */
export type AccessMode = "live" | "guest";

export interface DeskAccess {
  mode: AccessMode;
  user: DeskSessionUser | null;
  reason: string;
}

export const INTERNAL_LIVE_HEADER = "X-Desk-Live-Token";

const globalForAccess = globalThis as unknown as { __deskAccessStorage?: AsyncLocalStorage<DeskAccess> };
// One store per process, shared across Next.js route bundles.
const storage = (globalForAccess.__deskAccessStorage ??= new AsyncLocalStorage<DeskAccess>());

export function resolveAccess(headers: Headers): DeskAccess {
  const config = getAuthConfig();
  const user = decodeSession(readCookie(headers.get("cookie"), SESSION_COOKIE));
  if (!config.enforced) return { mode: "live", user, reason: "Login not enforced (local development)." };
  if (user && isLiveLogin(user.login, config)) return { mode: "live", user, reason: `Signed in as @${user.login}.` };
  if (isValidInternalLiveToken(headers.get(INTERNAL_LIVE_HEADER))) {
    return { mode: "live", user: null, reason: "Control-plane internal call." };
  }
  if (isAuthenticatedMcpWorkspace(headers)) {
    return { mode: "live", user: null, reason: "Authenticated Coder MCP workspace." };
  }
  return {
    mode: "guest",
    user,
    reason: user
      ? `@${user.login} is not on the live-demo allowlist — safe fallback mode.`
      : "Not signed in — safe fallback mode.",
  };
}

/** Mirrors coder-verify's check against the raw env (getEnv() itself depends on access). */
function isAuthenticatedMcpWorkspace(headers: Headers): boolean {
  const expected = (process.env.DESK_MCP_SHARED_SECRET ?? "").trim();
  const workspaceName = (process.env.CODER_WORKSPACE_NAME ?? "desk-analyst-sandbox").trim() || "desk-analyst-sandbox";
  const secret = headers.get("X-Desk-MCP-Secret");
  if (!secret || !expected || expected === "dev-desk-mcp-secret") return false;
  if (headers.get("Coder-Workspace") !== workspaceName) return false;
  const a = Buffer.from(secret);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Current request's access. Outside a request scope, fail closed whenever login is enforced. */
export function currentAccess(): DeskAccess {
  const store = storage.getStore();
  if (store) return store;
  return getAuthConfig().enforced
    ? { mode: "guest", user: null, reason: "No request scope — safe fallback mode." }
    : { mode: "live", user: null, reason: "Login not enforced (local development)." };
}

export function isGuestAccess(): boolean {
  return currentAccess().mode === "guest";
}

export function runWithAccess<T>(access: DeskAccess, fn: () => T): T {
  return storage.run(access, fn);
}

/** Wraps a route handler so every lib call inside it sees the caller's access mode. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function withDeskAccess<H extends (request: Request, ...rest: any[]) => any>(handler: H): H {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const wrapped = (request: Request, ...rest: any[]) =>
    runWithAccess(resolveAccess(request?.headers ?? new Headers()), () => handler(request, ...rest));
  return wrapped as H;
}
