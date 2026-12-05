"use client";

import { Loader2, RotateCcw, ScrollText, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { HealthResponse, SponsorStatusState } from "@/lib/contracts";
import { AuditDrawer } from "@/components/AuditDrawer";
import { DeskWorkbench } from "@/components/DeskWorkbench";
import { capLabel } from "./autonomyApi";
import { cx } from "./primitives";
import { SlackWorkspace } from "./SlackWorkspace";
import { useWorkspace, type Workspace } from "./useWorkspace";

type Mode = "chat" | "desk";

const SPONSOR_ORDER: Array<[keyof HealthResponse["sponsors"], string]> = [
  ["mongodb", "MongoDB Atlas"],
  ["cognee", "Cognee Memory"],
  ["claude", "Anthropic Claude"],
  ["coder", "Coder Workspaces"],
  ["you", "You.com Live Wire"],
  ["brokerage", "Brokerage Adapter"],
];

const STATE_DOT: Record<SponsorStatusState, string> = {
  live: "bg-emerald-400",
  fallback: "bg-amber-400",
  simulated: "bg-sky-400",
  disabled: "bg-slate-600",
  error: "bg-rose-400",
};

function StatusPill({ health }: { health: HealthResponse | null }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const entries = health ? SPONSOR_ORDER.map(([key, label]) => ({ key, label, entry: health.sponsors[key] })) : [];
  const counted = entries.filter((e) => e.entry && e.entry.state !== "disabled");
  const live = counted.filter((e) => e.entry.state === "live").length;
  const anyError = counted.some((e) => e.entry.state === "error");
  const tone = !health ? "bg-slate-500" : anyError ? "bg-rose-400" : live === counted.length ? "bg-emerald-400" : "bg-amber-400";

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((o) => !o)}
        className="inline-flex h-8 items-center gap-2 rounded-full px-3 text-[12.5px] text-slate-300 ring-1 ring-white/[0.08] transition-colors hover:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-cyan-300/50"
      >
        <span className="relative flex h-2 w-2">
          {health && !anyError && <span className={cx("absolute inline-flex h-full w-full animate-ping rounded-full opacity-40", tone)} />}
          <span className={cx("relative inline-flex h-2 w-2 rounded-full", tone)} />
        </span>
        <span className="whitespace-nowrap tabular-nums">{health ? `${live}/${counted.length} Live` : "Checking…"}</span>
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Integration status"
          className="absolute right-0 top-full z-50 mt-2 w-[320px] rounded-xl border border-white/[0.08] bg-[#151b26] p-2 shadow-[0_18px_40px_-12px_rgba(0,0,0,0.75)]"
        >
          <p className="px-2 pb-1.5 pt-1 text-[12.5px] font-medium text-slate-300">Integrations</p>
          {!health && <p className="px-2 py-2 text-[13px] text-slate-500">Waiting for /api/health…</p>}
          <ul>
            {entries.map(({ key, label, entry }) => (
              <li key={key} className="flex items-start gap-2.5 rounded-lg px-2 py-2 hover:bg-white/[0.02]">
                <span className={cx("mt-1.5 h-2 w-2 shrink-0 rounded-full", STATE_DOT[entry?.state ?? "disabled"])} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-[13px] text-slate-100">{label}</span>
                    <span className="text-[11.5px] capitalize tabular-nums text-slate-500">
                      {entry?.state ?? "unknown"}
                      {entry?.latencyMs !== undefined && ` · ${Math.round(entry.latencyMs)}ms`}
                    </span>
                  </span>
                  {entry?.detail && <span className="mt-0.5 line-clamp-2 block text-[12px] leading-snug text-slate-500">{entry.detail}</span>}
                </span>
              </li>
            ))}
          </ul>
          {health && (
            <p className="border-t border-white/[0.06] px-2 pb-1 pt-2 text-[11.5px] text-slate-500">
              Brokerage: {health.brokerageAdapter === "paper_deterministic" ? "paper (deterministic)" : "Robinhood MCP"}
              {health.demoFallbackEnabled && " · safe fallback on"}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

const CAP_PRESETS = [50_000, 100_000, 150_000];

/** Calm top-bar pill for the PM's pre-authorized autonomy mandate, with a compact editing popover. */
function SafeLimitsPill({ ws }: { ws: Workspace }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const m = ws.mandate;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const stopPct = Number.isFinite(m.maxStopLossPct) ? `${m.maxStopLossPct}%` : "3.5%";
  const orderTypes = m.allowedOrderTypes.length ? m.allowedOrderTypes.join("/") : "LIMIT";

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((o) => !o)}
        title="Pre-authorized autonomy mandate"
        className="inline-flex h-8 items-center gap-2 rounded-full px-3 text-[12.5px] text-slate-300 ring-1 ring-white/[0.08] transition-colors hover:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-cyan-300/50"
      >
        <span className={cx("h-2 w-2 rounded-full", m.enabled ? "bg-emerald-400" : "bg-amber-400")} />
        <span className="whitespace-nowrap tabular-nums">{m.enabled ? `Auto ≤ ${capLabel(m.maxAutoNotionalUsd)}` : "Auto Paused"}</span>
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Safe limits"
          className="absolute right-0 top-full z-50 mt-2 w-[320px] rounded-xl border border-white/[0.08] bg-[#151b26] p-4 shadow-[0_18px_40px_-12px_rgba(0,0,0,0.75)]"
        >
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-[13.5px] font-medium text-slate-100">Autonomous Safe-Limit Execution</p>
              <p className="mt-0.5 text-[12px] leading-snug text-slate-500">
                Agents fill trades on their own inside this mandate. Anything larger escalates to you.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={m.enabled}
              aria-label="Autonomous Safe-Limit Execution"
              disabled={ws.mandateSaving}
              onClick={() => void ws.updateMandate({ enabled: !m.enabled })}
              className={cx(
                "relative mt-0.5 inline-flex h-[22px] w-[38px] shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/60 disabled:opacity-60",
                m.enabled ? "bg-emerald-500" : "bg-slate-600"
              )}
            >
              <span
                className={cx(
                  "inline-block h-[18px] w-[18px] rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,0.4)] transition-transform duration-200 ease-out",
                  m.enabled ? "translate-x-[18px]" : "translate-x-[2px]"
                )}
              />
            </button>
          </div>
          <p className={cx("mt-2 text-[12px] font-medium", m.enabled ? "text-emerald-300" : "text-amber-200")}>
            {m.enabled ? "On" : "Paused · every trade waits for you"}
          </p>

          <p className="mt-4 text-[12px] font-medium text-slate-400">Auto-execution cap</p>
          <div role="radiogroup" aria-label="Auto-execution cap" className="mt-1.5 grid grid-cols-3 gap-1 rounded-lg bg-white/[0.03] p-1 ring-1 ring-white/[0.06]">
            {CAP_PRESETS.map((cap) => {
              const selected = m.maxAutoNotionalUsd === cap;
              return (
                <button
                  key={cap}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={ws.mandateSaving}
                  onClick={() => !selected && void ws.updateMandate({ maxAutoNotionalUsd: cap })}
                  className={cx(
                    "h-7 rounded-md text-[12.5px] font-medium tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/50 disabled:cursor-wait",
                    selected ? "bg-[#1f2938] text-slate-50 shadow-[0_1px_3px_rgba(0,0,0,0.4)]" : "text-slate-400 hover:text-slate-200"
                  )}
                >
                  {capLabel(cap)}
                </button>
              );
            })}
          </div>

          <p className="mt-4 border-t border-white/[0.06] pt-3 text-[12px] leading-relaxed text-slate-400">
            ≥ {Math.round(m.minConfidence * 100)}% conviction · {orderTypes} only · ≤ {stopPct} stop · Coder zero-secret isolation
          </p>
          {ws.mandateSaving && <p className="mt-2 text-[12px] text-slate-500">Saving…</p>}
          {ws.mandateError && (
            <p role="alert" className="mt-2 text-[12px] text-rose-200">
              Couldn&apos;t update the mandate: {ws.mandateError}
            </p>
          )}
          {!ws.mandateLoaded && !ws.mandateError && (
            <p className="mt-2 text-[11.5px] text-slate-500">Showing default limits until /api/autonomy responds.</p>
          )}
        </div>
      )}
    </div>
  );
}

function ResetButton({ ws }: { ws: Workspace }) {
  const [confirming, setConfirming] = useState(false);
  useEffect(() => {
    if (!confirming) return;
    const t = setTimeout(() => setConfirming(false), 4000);
    return () => clearTimeout(t);
  }, [confirming]);
  return (
    <button
      type="button"
      disabled={ws.resetting}
      onClick={() => {
        if (!confirming) return setConfirming(true);
        setConfirming(false);
        void ws.reset();
      }}
      title="Clear the board, tickets and ledger back to the demo seed"
      className={cx(
        "inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/50 disabled:opacity-60",
        confirming ? "bg-rose-400/10 text-rose-200 ring-1 ring-rose-400/25" : "text-slate-400 hover:bg-white/[0.04] hover:text-slate-200"
      )}
    >
      {ws.resetting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
      <span className="hidden sm:inline">{ws.resetting ? "Resetting…" : confirming ? "Click to confirm" : "Reset"}</span>
    </button>
  );
}

export function WorkspaceShell() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [mode, setModeState] = useState<Mode>(params.get("mode") === "desk" ? "desk" : "chat");
  // Desk Mode mounts on first visit and then stays mounted, so toggling is instant and lossless.
  const [deskMounted, setDeskMounted] = useState(mode === "desk");
  const [audit, setAudit] = useState<{ open: boolean; ticketId: string | null }>({ open: false, ticketId: null });

  const ws = useWorkspace(mode === "chat");

  useEffect(() => {
    const next: Mode = params.get("mode") === "desk" ? "desk" : "chat";
    setModeState(next);
    if (next === "desk") setDeskMounted(true);
  }, [params]);

  const setMode = useCallback(
    (next: Mode) => {
      setModeState(next);
      if (next === "desk") setDeskMounted(true);
      router.replace(next === "desk" ? `${pathname}?mode=desk` : pathname, { scroll: false });
    },
    [pathname, router]
  );

  const openAudit = useCallback((ticketId: string | null) => setAudit({ open: true, ticketId }), []);

  const verified = ws.verification?.valid === true;

  return (
    <div className="flex h-[100dvh] min-h-0 flex-col overflow-hidden bg-[#0b0e14] text-slate-200 antialiased selection:bg-cyan-400/25 selection:text-white">
      <header className="relative z-40 flex h-[52px] shrink-0 items-center justify-between gap-2 border-b border-white/[0.06] bg-[#0b0e14] px-3 sm:px-4">
        <div className="flex min-w-0 shrink-0 items-center gap-3">
          <Link href="/" className="flex items-center gap-2 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/50">
            <span className="relative inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#151b26] ring-1 ring-white/[0.08]">
              <svg viewBox="0 0 32 32" className="h-4 w-4" aria-hidden>
                <path d="M9 8h7.2c4.6 0 7.8 3.2 7.8 8s-3.2 8-7.8 8H9z" fill="none" stroke="#10b981" strokeWidth="3" strokeLinejoin="round" />
              </svg>
              <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-cyan-400 ring-2 ring-[#0b0e14]" />
            </span>
            <span className="hidden text-[14px] font-semibold tracking-[-0.01em] text-slate-100 sm:inline">Desk</span>
            <span className="hidden text-[13px] text-slate-500 lg:inline">Apex Ridge</span>
          </Link>
          <nav className="hidden items-center gap-1 xl:flex" aria-label="Site">
            <Link href="/" className="rounded-md px-2 py-1 text-[13px] text-slate-500 transition-colors hover:text-slate-200">
              Home
            </Link>
            <Link href="/onboarding" className="rounded-md px-2 py-1 text-[13px] text-slate-500 transition-colors hover:text-slate-200">
              Onboarding
            </Link>
          </nav>
        </div>

        <div role="tablist" aria-label="Workspace mode" className="flex items-center rounded-full bg-white/[0.04] p-0.5 ring-1 ring-white/[0.06]">
          {(
            [
              ["chat", "Chat"],
              ["desk", "Desk Mode"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              role="tab"
              type="button"
              aria-selected={mode === key}
              onClick={() => setMode(key)}
              className={cx(
                "h-7 whitespace-nowrap rounded-full px-3.5 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/50",
                mode === key ? "bg-[#1c2432] text-slate-50 shadow-[0_1px_3px_rgba(0,0,0,0.4)]" : "text-slate-400 hover:text-slate-200"
              )}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex min-w-0 items-center justify-end gap-1.5 sm:gap-2">
          <div className="hidden lg:block">
            <StatusPill health={ws.health} />
          </div>
          <SafeLimitsPill ws={ws} />
          <button
            type="button"
            onClick={() => openAudit(null)}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-[12.5px] text-slate-300 ring-1 ring-white/[0.08] transition-colors hover:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-cyan-300/50"
          >
            <ScrollText className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <span className="hidden whitespace-nowrap md:inline">Audit Ledger</span>
            {ws.eventCount > 0 && (
              <span
                title={ws.verification?.detail ?? "SHA-256 hash chain"}
                className={cx(
                  "inline-flex items-center gap-0.5 rounded-full px-1.5 text-[11px] tabular-nums",
                  verified ? "bg-emerald-400/10 text-emerald-300" : "bg-amber-400/10 text-amber-200"
                )}
              >
                {verified && <ShieldCheck className="h-3 w-3" />}
                {ws.eventCount}
              </span>
            )}
          </button>
          <ResetButton ws={ws} />
        </div>
      </header>

      <div className={cx("min-h-0 flex-1", mode === "chat" ? "flex" : "hidden")}>
        <SlackWorkspace ws={ws} onOpenAudit={openAudit} onSwitchToDesk={() => setMode("desk")} />
      </div>

      {deskMounted && (
        <div
          className={cx(
            // DeskWorkbench sizes itself to the viewport; fit it under the switcher bar instead.
            "min-h-0 flex-1 overflow-hidden [&>div]:!h-full",
            mode === "desk" ? "block" : "hidden"
          )}
        >
          <DeskWorkbench />
        </div>
      )}

      <AuditDrawer
        open={audit.open}
        ticketId={audit.ticketId}
        tickets={ws.tickets}
        refreshKey={ws.refreshKey}
        onClose={() => setAudit((a) => ({ ...a, open: false }))}
      />
    </div>
  );
}
