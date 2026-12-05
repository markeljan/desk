"use client";

import {
  Activity,
  AlertTriangle,
  ScrollText,
  ShieldAlert,
  ShieldCheck,
  ShieldHalf,
} from "lucide-react";
import type { HealthResponse, SponsorHealthEntry } from "@/lib/contracts";
import { SPONSOR_STATE_LABEL, fmtInt, fmtMs, fmtTime } from "@/components/desk/format";
import type { DemoRunState, DemoStepStatus, TopStatusBarProps } from "@/components/desk/types";
import {
  Badge,
  Button,
  Num,
  Skeleton,
  StatusDot,
  TONE_TEXT,
  Tooltip,
  cn,
  sponsorTone,
  type Tone,
} from "@/components/desk/ui";

/* ───────────────────────────── integrations ───────────────────────────── */

type SponsorKey = keyof HealthResponse["sponsors"];

/** Fixed display order + judge-facing names for the six integrations. */
const SPONSORS: ReadonlyArray<{ key: SponsorKey; name: string }> = [
  { key: "mongodb", name: "MongoDB Atlas" },
  { key: "cognee", name: "Cognee Graph" },
  { key: "coder", name: "Coder Boundary" },
  { key: "claude", name: "Claude" },
  { key: "you", name: "You.com" },
  { key: "brokerage", name: "Brokerage" },
];

function sponsorDisplayName(key: SponsorKey, fallback: string, health: HealthResponse | null): string {
  if (key !== "brokerage" || !health) return fallback;
  return health.brokerageAdapter === "paper_deterministic" ? "Brokerage · Paper" : "Brokerage · Robinhood MCP";
}

function SponsorPill({
  name,
  entry,
  unknownDetail,
  align,
}: {
  name: string;
  /** `undefined` when the health endpoint has not produced this entry. */
  entry: SponsorHealthEntry | undefined;
  unknownDetail: string;
  align: "start" | "center" | "end";
}) {
  const tone: Tone = entry ? sponsorTone(entry.state) : "zinc";
  const stateLabel = entry ? SPONSOR_STATE_LABEL[entry.state] ?? "UNKNOWN" : "UNKNOWN";
  const live = entry?.state === "live";
  const latency = entry?.latencyMs;
  const detail = entry ? entry.detail : unknownDetail;

  return (
    <Tooltip
      side="bottom"
      align={align}
      content={
        <span className="block min-w-[180px] space-y-1">
          <span className="flex items-center justify-between gap-4">
            <span className="font-semibold text-zinc-100">{name}</span>
            <span className={cn("text-[10px] font-semibold uppercase tracking-[0.06em]", TONE_TEXT[tone])}>
              {stateLabel}
            </span>
          </span>
          {detail ? <span className="block break-words text-zinc-300">{detail}</span> : null}
          {latency !== undefined ? (
            <span className="block text-zinc-500">
              Latency <span className="desk-num text-zinc-200">{fmtMs(latency)}</span>
            </span>
          ) : null}
        </span>
      }
    >
      <span
        tabIndex={0}
        aria-label={`${name}: ${stateLabel}`}
        className="inline-flex h-5 shrink-0 cursor-default items-center gap-1.5 whitespace-nowrap rounded border border-zinc-800/80 bg-[#0d1117] px-1.5 leading-none transition-colors hover:border-zinc-700"
      >
        <StatusDot tone={tone} pulse={live} />
        <span className="font-medium text-zinc-200">{name}</span>
        <span className={cn("hidden text-[10px] font-semibold uppercase tracking-[0.06em] lg:inline", TONE_TEXT[tone])}>
          {stateLabel}
        </span>
        {latency !== undefined ? (
          <Num className={cn("text-[10px] text-zinc-500", live ? "hidden xl:inline" : "hidden 2xl:inline")}>
            {fmtMs(latency)}
          </Num>
        ) : null}
      </span>
    </Tooltip>
  );
}

/* ───────────────────────────── demo flow tracker ───────────────────────────── */

const STEP_SEGMENT: Record<DemoStepStatus, string> = {
  pending: "bg-zinc-700/70",
  running: "bg-cyan-400 animate-pulse",
  done: "bg-emerald-500",
  error: "bg-rose-500",
};

function DemoTracker({ demoRun }: { demoRun: DemoRunState }) {
  const steps = demoRun.steps;
  if (steps.length === 0) return null;

  const total = steps.length;
  const runningIndex = steps.findIndex((step) => step.status === "running");
  const errorIndex = steps.findIndex((step) => step.status === "error");
  const doneCount = steps.filter((step) => step.status === "done").length;

  let tone: Tone = "zinc";
  let position: string | null = null;
  let label: string;

  if (demoRun.error) {
    tone = "rose";
    position = errorIndex >= 0 ? `${errorIndex + 1}/${total}` : null;
    label = demoRun.error;
  } else if (runningIndex >= 0) {
    tone = "cyan";
    position = `${runningIndex + 1}/${total}`;
    label = steps[runningIndex].label;
  } else if (demoRun.awaitingApproval) {
    tone = "amber";
    label = "Awaiting Human PM approval";
  } else if (doneCount === total) {
    tone = "emerald";
    position = `${total}/${total}`;
    label = "Demo flow complete";
  } else {
    position = `${doneCount}/${total}`;
    label = "Demo flow paused";
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-w-0 max-w-full flex-col items-center gap-1"
      title={demoRun.error ?? label}
    >
      <div className={cn("flex min-w-0 max-w-full items-center gap-1.5 text-[10.5px] font-semibold leading-none", TONE_TEXT[tone])}>
        {position ? <Num className="shrink-0">{position}</Num> : null}
        {position ? <span className="shrink-0 text-zinc-600">·</span> : null}
        <span className="min-w-0 truncate">{label}</span>
      </div>
      <div className="flex shrink-0 items-center gap-0.5">
        {steps.map((step) => (
          <span
            key={step.key}
            title={`${step.label} — ${step.status}`}
            className={cn("h-1 w-3 rounded-[1px]", STEP_SEGMENT[step.status])}
          />
        ))}
      </div>
    </div>
  );
}

/* ───────────────────────────── brand ───────────────────────────── */

function BrandMark() {
  return (
    <svg aria-hidden viewBox="0 0 32 32" className="h-6 w-6 shrink-0">
      <rect width="32" height="32" rx="7" fill="#07090d" />
      <rect x="0.5" y="0.5" width="31" height="31" rx="6.5" fill="none" stroke="#27272a" />
      <path
        d="M9 8h7.2c4.6 0 7.8 3.2 7.8 8s-3.2 8-7.8 8H9z"
        fill="none"
        stroke="#10b981"
        strokeWidth="2.6"
        strokeLinejoin="round"
      />
      <circle cx="25" cy="7" r="2.6" fill="#06b6d4" />
    </svg>
  );
}

/* ───────────────────────────── top status bar ───────────────────────────── */

export function TopStatusBar({
  health,
  healthError,
  degradedEndpoints,
  storageMode,
  loaded,
  lastSyncAt,
  forceFallback,
  onOpenAudit,
  demoRun,
  busy,
  eventCount,
  verification,
}: TopStatusBarProps) {
  const degraded = Array.isArray(degradedEndpoints) ? degradedEndpoints : [];
  const safeEventCount = Number.isFinite(eventCount) ? Math.max(0, eventCount) : 0;

  const chainTone: Tone = verification ? (verification.valid ? "emerald" : "rose") : "zinc";
  const chainLabel = verification ? (verification.valid ? "SHA-256 Verified" : "Chain Broken") : "SHA-256";
  const ChainIcon = verification && !verification.valid ? ShieldAlert : ShieldCheck;
  const unknownDetail = healthError ?? "Health endpoint has not responded yet";

  return (
    <header className="relative z-30 shrink-0 border-b border-zinc-800/80 bg-[#0d1117]">
      {/* Row 1 — brand · demo tracker · audit (demo & reset controls live in the ⚙ settings menu) */}
      <div className="flex h-11 items-center justify-between gap-3 px-4">
        <div className="flex min-w-0 shrink-0 items-center gap-2.5">
          <BrandMark />
          <span className="text-[14px] font-bold leading-none tracking-[0.2em] text-zinc-50">DESK</span>
          <span aria-hidden className="h-4 w-px shrink-0 bg-zinc-800" />
          <span className="hidden truncate text-[12px] italic leading-none text-zinc-400 lg:block">
            Apex Ridge Institutional Control Plane
          </span>
        </div>

        <div className="flex min-w-0 flex-1 items-center justify-center px-2">
          <DemoTracker demoRun={demoRun} />
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Tooltip
            align="end"
            content={
              <span className="block space-y-1">
                <span className="block font-semibold text-zinc-100">Immutable Financial Event Ledger</span>
                {verification ? (
                  <>
                    <span className={cn("block break-words", verification.valid ? "text-zinc-300" : "text-rose-300")}>
                      {verification.detail || (verification.valid ? "Hash chain intact." : "Hash chain is broken.")}
                    </span>
                    <span className="block text-zinc-500">
                      Checked <span className="desk-num text-zinc-200">{fmtInt(verification.checkedCount)}</span>{" "}
                      {verification.checkedCount === 1 ? "event" : "events"}
                    </span>
                  </>
                ) : (
                  <span className="block text-zinc-400">Hash chain has not been verified yet.</span>
                )}
              </span>
            }
          >
            <Button
              variant="outline"
              size="sm"
              icon={ScrollText}
              onClick={onOpenAudit}
              aria-label={`Open audit log, ${safeEventCount} ${safeEventCount === 1 ? "event" : "events"}`}
            >
              <span>Audit Log</span>
              <Num className="text-[11px] font-medium text-zinc-400">
                {fmtInt(safeEventCount)}
                <span className="hidden xl:inline"> {safeEventCount === 1 ? "event" : "events"}</span>
              </Num>
              <Badge tone={chainTone} icon={ChainIcon}>
                {chainLabel}
              </Badge>
            </Button>
          </Tooltip>
        </div>
      </div>

      {/* Row 2 — integration telemetry strip */}
      <div className="flex h-[30px] items-center justify-between gap-3 border-t border-zinc-800/80 bg-[#0a0d12] px-4 text-[11px]">
        <div className="flex shrink-0 items-center gap-1">
          <span className="mr-1 flex shrink-0 items-center">
            <Activity aria-hidden className="h-3 w-3 text-zinc-600 2xl:hidden" strokeWidth={2.2} />
            <span className="desk-label sr-only 2xl:not-sr-only">Integrations</span>
          </span>
          {!health && !loaded
            ? SPONSORS.map((sponsor) => <Skeleton key={sponsor.key} className="h-5 w-[118px]" />)
            : SPONSORS.map((sponsor, index) => (
                <SponsorPill
                  key={sponsor.key}
                  name={sponsorDisplayName(sponsor.key, sponsor.name, health)}
                  entry={health?.sponsors?.[sponsor.key]}
                  unknownDetail={unknownDetail}
                  align={index === 0 ? "start" : "center"}
                />
              ))}
        </div>

        <div className="flex min-w-0 flex-1 items-center justify-end gap-3">
          {forceFallback ? (
            <Badge tone="amber" icon={ShieldHalf} title="Interactive actions bypass live adapters and use deterministic fallbacks">
              Safe Fallback Forced
            </Badge>
          ) : null}

          {degraded.length > 0 ? (
            <span
              title={`Retrying: ${degraded.join(", ")}`}
              className="inline-flex min-w-0 shrink-[10] items-center gap-1 font-medium text-amber-300"
            >
              <AlertTriangle aria-hidden className="h-3 w-3 shrink-0 text-amber-400" />
              <span className="min-w-0 truncate">API degraded: {degraded.join(", ")}</span>
            </span>
          ) : null}

          {storageMode === "mongodb_live" ? (
            <span className="inline-flex min-w-0 shrink items-center gap-1.5 font-medium text-emerald-300">
              <StatusDot tone="emerald" />
              <span className="min-w-0 truncate">Atlas · live</span>
            </span>
          ) : storageMode === "memory_fallback" ? (
            <span className="inline-flex min-w-0 shrink items-center gap-1.5 font-medium text-amber-300">
              <StatusDot tone="amber" />
              <span className="min-w-0 truncate">In-memory fallback</span>
            </span>
          ) : null}

          {lastSyncAt ? (
            <span className="desk-num shrink-0 whitespace-nowrap text-zinc-500">Synced {fmtTime(lastSyncAt)}</span>
          ) : null}
        </div>
      </div>
    </header>
  );
}

export default TopStatusBar;
