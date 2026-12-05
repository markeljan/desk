import type { AutonomousTradeRequest, AutonomousTradeResponse, AutonomyMandate } from "@/lib/contracts";

/** Shown until `GET /api/autonomy` answers, and whenever it is missing or slow. */
export const DEFAULT_MANDATE: AutonomyMandate = {
  enabled: true,
  maxAutoNotionalUsd: 100_000,
  minConfidence: 0.8,
  maxStopLossPct: 3.5,
  allowedOrderTypes: ["LIMIT"],
  requireRiskClear: true,
  preAuthorizedBy: "human:markel",
  updatedAt: "",
};

type Result<T> = { ok: true; data: T } | { ok: false; status: number; error: string };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function call<T>(path: string, init: RequestInit | undefined, timeoutMs: number, pick: (body: Record<string, unknown>) => T | null): Promise<Result<T>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(path, {
      cache: "no-store",
      ...init,
      headers: { Accept: "application/json", ...(init?.body ? { "Content-Type": "application/json" } : {}) },
      signal: controller.signal,
    });
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(await res.text());
    } catch {
      parsed = null;
    }
    const body = isObject(parsed) ? parsed : {};
    if (!res.ok) {
      const error =
        (typeof body.error === "string" && body.error) ||
        (res.status === 404 ? `${path} isn't available yet.` : `Request failed (HTTP ${res.status}).`);
      return { ok: false, status: res.status, error };
    }
    const data = pick(body);
    return data === null ? { ok: false, status: res.status, error: "Unexpected response shape." } : { ok: true, data };
  } catch (error) {
    const aborted = error instanceof DOMException && error.name === "AbortError";
    return {
      ok: false,
      status: 0,
      error: aborted ? `Timed out after ${Math.round(timeoutMs / 1000)}s.` : "Network request failed.",
    };
  } finally {
    clearTimeout(timer);
  }
}

function normalizeMandate(raw: unknown): AutonomyMandate | null {
  if (!isObject(raw)) return null;
  const num = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? v : d);
  return {
    enabled: typeof raw.enabled === "boolean" ? raw.enabled : DEFAULT_MANDATE.enabled,
    maxAutoNotionalUsd: num(raw.maxAutoNotionalUsd, DEFAULT_MANDATE.maxAutoNotionalUsd),
    minConfidence: num(raw.minConfidence, DEFAULT_MANDATE.minConfidence),
    maxStopLossPct: num(raw.maxStopLossPct, DEFAULT_MANDATE.maxStopLossPct),
    allowedOrderTypes: Array.isArray(raw.allowedOrderTypes)
      ? raw.allowedOrderTypes.filter((t): t is "LIMIT" | "MARKET" => t === "LIMIT" || t === "MARKET")
      : DEFAULT_MANDATE.allowedOrderTypes,
    requireRiskClear: typeof raw.requireRiskClear === "boolean" ? raw.requireRiskClear : true,
    preAuthorizedBy: typeof raw.preAuthorizedBy === "string" ? raw.preAuthorizedBy : DEFAULT_MANDATE.preAuthorizedBy,
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : "",
  };
}

export const autonomyApi = {
  /** GET /api/autonomy */
  get: () => call("/api/autonomy", undefined, 8_000, (b) => normalizeMandate(b.mandate)),

  /** POST /api/autonomy */
  update: (patch: { enabled?: boolean; maxAutoNotionalUsd?: number; minConfidence?: number }) =>
    call("/api/autonomy", { method: "POST", body: JSON.stringify(patch) }, 10_000, (b) => normalizeMandate(b.mandate)),

  /** POST /api/agents/autonomous — agents analyze, check the mandate, and either fill or escalate. */
  trade: (payload: AutonomousTradeRequest) =>
    call<AutonomousTradeResponse>(
      "/api/agents/autonomous",
      { method: "POST", body: JSON.stringify(payload) },
      180_000,
      (b) => (isObject(b.ticket) && isObject(b.autonomy) ? (b as unknown as AutonomousTradeResponse) : null)
    ),
};

export function capLabel(usd: number) {
  if (usd >= 1_000_000) return `$${(usd / 1_000_000).toFixed(usd % 1_000_000 === 0 ? 0 : 1)}M`;
  if (usd >= 1_000) return `$${Math.round(usd / 1_000)}k`;
  return `$${usd}`;
}

/** Fills executed under the PM's pre-authorized mandate carry an `autonomy-mandate` approver id. */
export function isAutonomousApprover(actorId: string | undefined) {
  return Boolean(actorId && actorId.includes("autonomy-mandate"));
}
