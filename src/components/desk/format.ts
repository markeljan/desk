import type {
  BoardChannelSlug,
  BoardCitationType,
  FinancialEventType,
  SourceConnectorType,
  SponsorStatusState,
} from "@/lib/contracts";

/**
 * Pure, deterministic formatters for the Desk UI.
 *
 * Every function tolerates `undefined` / `null` / `NaN` and returns an em dash
 * instead of throwing, so a half-populated document can never crash a pane.
 * A fixed "en-US" locale keeps output identical across machines.
 */

export const EM_DASH = "—";

function isNum(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

const USD_2 = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const USD_0 = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

const INT = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const QTY = new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 });

/** `$144.50` — per-share prices, always two decimals. */
export function fmtPrice(value: unknown): string {
  return isNum(value) ? USD_2.format(value) : EM_DASH;
}

/** `$212,700.00` (or `$212,700` with `whole`) — notional USD. */
export function fmtUsd(value: unknown, opts: { whole?: boolean } = {}): string {
  if (!isNum(value)) return EM_DASH;
  return opts.whole ? USD_0.format(value) : USD_2.format(value);
}

/** `$4.60M` / `$212.7K` — compact notional for tight chips. */
export function fmtUsdCompact(value: unknown): string {
  if (!isNum(value)) return EM_DASH;
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(1)}K`;
  return `${sign}$${abs.toFixed(0)}`;
}

/** `1,500` — share quantities. */
export function fmtQty(value: unknown): string {
  return isNum(value) ? QTY.format(value) : EM_DASH;
}

/** `1,024` — plain integer counts. */
export function fmtInt(value: unknown): string {
  return isNum(value) ? INT.format(value) : EM_DASH;
}

/** Ratio in `[0, 1]` → `72%`. */
export function fmtRatioPct(value: unknown, digits = 0): string {
  return isNum(value) ? `${(clamp01(value) * 100).toFixed(digits)}%` : EM_DASH;
}

/** Already-a-percent number → `-6.4%` (sign preserved, explicit `+` optional). */
export function fmtPct(value: unknown, digits = 1, opts: { plus?: boolean } = {}): string {
  if (!isNum(value)) return EM_DASH;
  const sign = opts.plus && value > 0 ? "+" : "";
  return `${sign}${value.toFixed(digits)}%`;
}

/** `42ms` / `1.84s` — adapter + memory latencies. */
export function fmtMs(value: unknown): string {
  if (!isNum(value)) return EM_DASH;
  if (value < 1000) return `${Math.round(value)}ms`;
  return `${(value / 1000).toFixed(2)}s`;
}

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function toDate(iso: unknown): Date | null {
  if (typeof iso !== "string" || iso.length === 0) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/**
 * `13:56:07` in the viewer's local time, 24h.
 * Only ever rendered for API data fetched after mount, so it cannot cause a
 * server/client hydration mismatch.
 */
export function fmtTime(iso: unknown): string {
  const d = toDate(iso);
  if (!d) return EM_DASH;
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

/** `13:56` local, 24h. */
export function fmtTimeShort(iso: unknown): string {
  const d = toDate(iso);
  if (!d) return EM_DASH;
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** `Dec 05 13:56:07` local. */
export function fmtDateTime(iso: unknown): string {
  const d = toDate(iso);
  if (!d) return EM_DASH;
  return `${MONTHS[d.getMonth()]} ${pad2(d.getDate())} ${fmtTime(iso)}`;
}

/** `2026-12-05T13:56:07.000Z` → `2026-12-05 13:56:07Z` (UTC, ledger-style). */
export function fmtUtc(iso: unknown): string {
  const d = toDate(iso);
  if (!d) return EM_DASH;
  return `${d.toISOString().slice(0, 19).replace("T", " ")}Z`;
}

/** `8s ago` / `4m ago` / `2h ago`. Pass `nowMs` from state, never call Date.now() in render. */
export function fmtRelative(iso: unknown, nowMs: number): string {
  const d = toDate(iso);
  if (!d) return EM_DASH;
  const delta = Math.max(0, Math.round((nowMs - d.getTime()) / 1000));
  if (delta < 5) return "just now";
  if (delta < 60) return `${delta}s ago`;
  if (delta < 3600) return `${Math.floor(delta / 60)}m ago`;
  if (delta < 86_400) return `${Math.floor(delta / 3600)}h ago`;
  return `${Math.floor(delta / 86_400)}d ago`;
}

/** `9f2c41ab…7d03e1` — shortened SHA-256 digest. `GENESIS` and short values pass through. */
export function shortHash(hash: unknown, head = 8, tail = 6): string {
  if (typeof hash !== "string" || hash.length === 0) return EM_DASH;
  if (hash.length <= head + tail + 1) return hash;
  return `${hash.slice(0, head)}…${hash.slice(-tail)}`;
}

/** `tkt_V1StGXR8_Z5jdHi6B-myT` → `tkt_V1StGXR8…` for dense chips. */
export function shortId(id: unknown, keep = 12): string {
  if (typeof id !== "string" || id.length === 0) return EM_DASH;
  return id.length <= keep + 1 ? id : `${id.slice(0, keep)}…`;
}

export function truncate(text: unknown, max: number): string {
  if (typeof text !== "string") return "";
  return text.length <= max ? text : `${text.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${fmtInt(count)} ${count === 1 ? singular : plural}`;
}

/**
 * `POLICY-3.2-POST-DRAWDOWN-5PCT-CAP` → `POLICY-3.2`.
 * Falls back to the raw rule id when it does not follow the `POLICY-x.y-…` shape.
 */
export function policyShortLabel(ruleId: unknown): string {
  if (typeof ruleId !== "string" || ruleId.length === 0) return "POLICY";
  const match = /^(POLICY[-_ ]?\d+(?:\.\d+)?)/i.exec(ruleId);
  return match ? match[1].toUpperCase().replace(/[_ ]/g, "-") : truncate(ruleId, 22);
}

/** `POLICY-3.2-POST-DRAWDOWN-5PCT-CAP` → `Post Drawdown 5pct Cap`. */
export function policyRuleTitle(ruleId: unknown): string {
  if (typeof ruleId !== "string") return "";
  const rest = ruleId.replace(/^(POLICY[-_ ]?\d+(?:\.\d+)?)[-_ ]?/i, "");
  return rest
    .split(/[-_ ]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(" ");
}

/** `POLICY-3.2-…` → `§3.2` (empty string when no section number is present). */
export function policySection(ruleId: unknown): string {
  if (typeof ruleId !== "string") return "";
  const match = /(\d+\.\d+)/.exec(ruleId);
  return match ? `§${match[1]}` : "";
}

export const SOURCE_TYPE_LABEL: Record<SourceConnectorType, string> = {
  ems_fix_blotter: "EMS / FIX Blotter",
  firm_policy: "Firm Risk Policy",
  market_wire: "Market Wire",
  you_news: "You.com Live Wire",
  file_upload: "File Upload",
  agent_stream: "Agent Stream",
};

export function sourceTypeLabel(type: unknown): string {
  return typeof type === "string" && type in SOURCE_TYPE_LABEL
    ? SOURCE_TYPE_LABEL[type as SourceConnectorType]
    : "Data Drop";
}

export const CHANNEL_LABEL: Record<BoardChannelSlug, string> = {
  "desk-equities": "#desk-equities",
  "risk-compliance": "#risk-compliance",
  executions: "#executions",
};

export const CITATION_TYPE_LABEL: Record<BoardCitationType, string> = {
  cognee_memory: "Cognee Memory",
  data_drop: "Data Drop",
  signal: "Alpha Signal",
  you_web: "You.com Web",
  policy_rule: "Policy Rule",
};

export const SPONSOR_STATE_LABEL: Record<SponsorStatusState, string> = {
  live: "LIVE",
  fallback: "FALLBACK",
  simulated: "SIMULATED",
  disabled: "DISABLED",
  error: "ERROR",
};

export const EVENT_TYPE_LABEL: Record<FinancialEventType, string> = {
  PROPOSED: "PROPOSED",
  DELIBERATED: "DELIBERATED",
  APPROVED: "APPROVED",
  REJECTED: "REJECTED",
  EXECUTED: "EXECUTED",
  EXECUTION_FAILED: "EXECUTION FAILED",
};

export function adapterLabel(adapter: unknown): string {
  if (adapter === "robinhood_mcp") return "Robinhood MCP";
  if (adapter === "paper_deterministic") return "Paper Desk";
  return typeof adapter === "string" && adapter.length > 0 ? adapter : EM_DASH;
}

export function memoryProviderLabel(provider: unknown): string {
  return provider === "cognee_live" ? "Cognee Graph · Live" : "Local Graph · Fallback";
}

export function llmModeLabel(mode: unknown): string {
  return mode === "claude_live" ? "Claude · Live" : "Deterministic · Fallback";
}

export function verifiedViaLabel(via: unknown): string {
  if (via === "coder_api") return "Coder API";
  if (via === "coder_mcp") return "Coder MCP";
  if (via === "simulated_boundary") return "Simulated Boundary";
  return "Coder";
}

/** Bytes → `4.2 KB`. */
export function fmtBytes(value: unknown): string {
  if (!isNum(value)) return EM_DASH;
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

/** Stable pretty JSON for the raw event viewer; never throws on cycles. */
export function prettyJson(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2) ?? "";
  } catch {
    return String(value);
  }
}
