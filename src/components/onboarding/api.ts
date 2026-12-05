/**
 * Minimal never-throwing fetch helper for the onboarding flow. Network errors,
 * timeouts and non-JSON bodies all fold into `{ ok: false, error }` so the UI
 * can always name the problem and offer a retry.
 */
export type CallResult<T> = { ok: true; data: T } | { ok: false; error: string; status: number };

export async function call<T>(path: string, init?: RequestInit, timeoutMs = 30_000): Promise<CallResult<T>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(path, {
      cache: "no-store",
      ...init,
      headers: { Accept: "application/json", ...(init?.headers ?? {}) },
      signal: controller.signal,
    });
    const text = await response.text();
    let parsed: unknown = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    if (!response.ok) {
      const body = (parsed && typeof parsed === "object" ? parsed : {}) as { error?: unknown; message?: unknown };
      const message =
        (typeof body.error === "string" && body.error) ||
        (typeof body.message === "string" && body.message) ||
        `Request failed with HTTP ${response.status}`;
      return { ok: false, error: message, status: response.status };
    }
    if (parsed === null) return { ok: false, error: "The server returned an unreadable response.", status: response.status };
    return { ok: true, data: parsed as T };
  } catch (error) {
    const aborted = error instanceof DOMException && error.name === "AbortError";
    return {
      ok: false,
      status: 0,
      error: aborted ? `Timed out after ${Math.round(timeoutMs / 1000)}s.` : "Could not reach the Desk server.",
    };
  } finally {
    clearTimeout(timer);
  }
}

export function postJson(body: unknown): RequestInit {
  return { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}
