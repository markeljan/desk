import { SESSION_COOKIE, cookieAttributes } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/auth/logout — clears the session; the desk drops back to safe fallback mode. */
export function POST(request: Request) {
  const secure = new URL(request.url).protocol === "https:";
  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "Set-Cookie": `${SESSION_COOKIE}=; ${cookieAttributes(0, secure)}`,
    },
  });
}
