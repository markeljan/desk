import { resolveAccess } from "@/lib/auth/access";
import { getAuthConfig } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export interface SessionResponse {
  mode: "live" | "guest";
  reason: string;
  user: { login: string; name: string | null; avatarUrl: string | null } | null;
  loginAvailable: boolean;
  loginRequired: boolean;
}

/** GET /api/auth/session — who is signed in and whether this browser drives the live desk. */
export function GET(request: Request) {
  const config = getAuthConfig();
  const access = resolveAccess(request.headers);
  const body: SessionResponse = {
    mode: access.mode,
    reason: access.reason,
    user: access.user,
    loginAvailable: config.configured,
    loginRequired: config.enforced,
  };
  return Response.json(body, { headers: { "Cache-Control": "no-store" } });
}
