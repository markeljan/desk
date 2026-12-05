import {
  OAUTH_STATE_COOKIE,
  SESSION_COOKIE,
  SESSION_TTL_SECONDS,
  cookieAttributes,
  encodeSession,
  getAuthConfig,
  readCookie,
} from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function redirect(url: URL, path: string, cookies: string[]): Response {
  const headers = new Headers({ Location: new URL(path, url).toString(), "Cache-Control": "no-store" });
  for (const cookie of cookies) headers.append("Set-Cookie", cookie);
  return new Response(null, { status: 302, headers });
}

function withParam(path: string, key: string, value: string): string {
  return `${path}${path.includes("?") ? "&" : "?"}${key}=${encodeURIComponent(value)}`;
}

/** GET /api/auth/github/callback — exchanges the code, then sets the signed session cookie. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const config = getAuthConfig();
  const secure = url.protocol === "https:";
  const clearState = `${OAUTH_STATE_COOKIE}=; ${cookieAttributes(0, secure)}`;

  const [expectedState, rawReturnTo] = (readCookie(request.headers.get("cookie"), OAUTH_STATE_COOKIE) ?? "").split("|");
  const returnTo = rawReturnTo && rawReturnTo.startsWith("/") && !rawReturnTo.startsWith("//") ? rawReturnTo : "/app";
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");

  if (!config.configured) return redirect(url, withParam(returnTo, "auth_error", "not_configured"), [clearState]);
  if (!code || !state || !expectedState || state !== expectedState) {
    return redirect(url, withParam(returnTo, "auth_error", "state_mismatch"), [clearState]);
  }

  try {
    const tokenResponse = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({
        client_id: config.githubClientId,
        client_secret: config.githubClientSecret,
        code,
        redirect_uri: `${url.origin}/api/auth/github/callback`,
      }),
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    const token = (await tokenResponse.json()) as { access_token?: string };
    if (!token.access_token) throw new Error("GitHub did not return an access token.");

    const userResponse = await fetch("https://api.github.com/user", {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token.access_token}`,
        "User-Agent": "desk-control-plane",
      },
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    if (!userResponse.ok) throw new Error(`GitHub /user returned HTTP ${userResponse.status}.`);
    const user = (await userResponse.json()) as { login?: string; name?: string | null; avatar_url?: string | null };
    if (!user.login) throw new Error("GitHub user has no login.");

    const session = encodeSession({ login: user.login, name: user.name ?? null, avatarUrl: user.avatar_url ?? null });
    return redirect(url, returnTo, [
      clearState,
      `${SESSION_COOKIE}=${encodeURIComponent(session)}; ${cookieAttributes(SESSION_TTL_SECONDS, secure)}`,
    ]);
  } catch (error) {
    console.warn(`[desk:auth] GitHub login failed: ${error instanceof Error ? error.message : String(error)}`);
    return redirect(url, withParam(returnTo, "auth_error", "github_failed"), [clearState]);
  }
}
