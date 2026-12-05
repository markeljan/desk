import { OAUTH_STATE_COOKIE, cookieAttributes, getAuthConfig, randomState } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function safeReturnTo(value: string | null): string {
  return value && value.startsWith("/") && !value.startsWith("//") ? value : "/app";
}

/** GET /api/auth/github?returnTo=/app — starts the GitHub OAuth flow. */
export function GET(request: Request) {
  const url = new URL(request.url);
  const config = getAuthConfig();
  const returnTo = safeReturnTo(url.searchParams.get("returnTo"));
  if (!config.configured) {
    return Response.redirect(new URL(`${returnTo}${returnTo.includes("?") ? "&" : "?"}auth_error=not_configured`, url), 302);
  }
  const state = randomState();
  const redirectUri = `${url.origin}/api/auth/github/callback`;
  const authorize = new URL("https://github.com/login/oauth/authorize");
  authorize.searchParams.set("client_id", config.githubClientId);
  authorize.searchParams.set("redirect_uri", redirectUri);
  authorize.searchParams.set("state", state);
  authorize.searchParams.set("allow_signup", "false");
  const secure = url.protocol === "https:";
  return new Response(null, {
    status: 302,
    headers: {
      Location: authorize.toString(),
      "Set-Cookie": `${OAUTH_STATE_COOKIE}=${encodeURIComponent(`${state}|${returnTo}`)}; ${cookieAttributes(600, secure)}`,
      "Cache-Control": "no-store",
    },
  });
}
