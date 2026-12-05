"use client";

import { Github, Loader2, LogOut, Play, RotateCcw, Settings, ShieldAlert, ShieldHalf, Zap } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { DeskDemoControls } from "@/components/DeskWorkbench";
import { useSession } from "@/components/auth/useSession";
import { capLabel } from "./autonomyApi";
import { cx } from "./primitives";
import type { Workspace } from "./useWorkspace";

interface Props {
  ws: Workspace;
  mode: "chat" | "desk";
  desk: DeskDemoControls | null;
  /** Jump to #desk-equities before a chat-mode scenario runs. */
  onBeforeScenario: () => void;
}

function MenuItem({
  icon,
  label,
  hint,
  onClick,
  disabled,
  tone = "default",
}: {
  icon: ReactNode;
  label: string;
  hint?: string;
  onClick: () => void;
  disabled?: boolean;
  tone?: "default" | "danger";
}) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      className={cx(
        "flex w-full items-start gap-2.5 rounded-lg px-2 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/50 disabled:cursor-not-allowed disabled:opacity-50",
        tone === "danger" ? "hover:bg-rose-400/[0.08]" : "hover:bg-white/[0.04]"
      )}
    >
      <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center">{icon}</span>
      <span className="min-w-0">
        <span className={cx("block text-[13px]", tone === "danger" ? "text-rose-200" : "text-slate-100")}>{label}</span>
        {hint && <span className="mt-0.5 block text-[11.5px] leading-snug text-slate-500">{hint}</span>}
      </span>
    </button>
  );
}

function SectionLabel({ children }: { children: ReactNode }) {
  return <p className="px-2 pb-1 pt-2 text-[11.5px] font-medium uppercase tracking-[0.06em] text-slate-500">{children}</p>;
}

/** One ⚙ menu for account (GitHub login), demo scenarios, safe fallback and reset. */
export function SettingsMenu({ ws, mode, desk, onBeforeScenario }: Props) {
  const [open, setOpen] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const { session, signIn, signOut, signingOut } = useSession();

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

  useEffect(() => {
    if (!confirmReset) return;
    const t = setTimeout(() => setConfirmReset(false), 4000);
    return () => clearTimeout(t);
  }, [confirmReset]);

  const live = session?.mode === "live";
  const guest = session?.mode === "guest";
  const cap = capLabel(ws.mandate.maxAutoNotionalUsd);
  const running = ws.review.running;
  const deskMode = mode === "desk" && desk !== null;
  const resetting = deskMode ? desk.resetBusy : ws.resetting;

  const close = () => setOpen(false);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label="Settings and demo controls"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((o) => !o)}
        title={guest ? "Safe fallback mode — sign in for the live demo" : "Settings & demo controls"}
        className="relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-300 ring-1 ring-white/[0.08] transition-colors hover:bg-white/[0.04] hover:text-slate-100 focus-visible:outline-none focus-visible:ring-cyan-300/50"
      >
        {session?.user?.avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={session.user.avatarUrl} alt="" className="h-5 w-5 rounded-full" />
        ) : (
          <Settings className="h-4 w-4" />
        )}
        {session && (
          <span
            aria-hidden
            className={cx(
              "absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-[#0b0e14]",
              live ? "bg-emerald-400" : "bg-amber-400"
            )}
          />
        )}
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Settings"
          className="absolute right-0 top-full z-50 mt-2 max-h-[calc(100dvh-72px)] w-[300px] overflow-y-auto rounded-xl border border-white/[0.08] bg-[#151b26] p-2 shadow-[0_18px_40px_-12px_rgba(0,0,0,0.75)]"
        >
          {/* Account */}
          <div className="rounded-lg bg-white/[0.02] px-2.5 py-2.5 ring-1 ring-white/[0.05]">
            {!session ? (
              <p className="text-[12.5px] text-slate-500">Checking session…</p>
            ) : (
              <>
                <div className="flex items-center gap-2.5">
                  {session.user?.avatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={session.user.avatarUrl} alt="" className="h-8 w-8 rounded-full" />
                  ) : (
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.05] text-slate-400">
                      <Github className="h-4 w-4" />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] text-slate-100">
                      {session.user ? session.user.name || `@${session.user.login}` : "Guest"}
                    </p>
                    {session.user && <p className="truncate text-[11.5px] text-slate-500">@{session.user.login}</p>}
                  </div>
                  <span
                    className={cx(
                      "shrink-0 rounded-full px-2 py-px text-[11px] font-semibold ring-1",
                      live ? "bg-emerald-400/10 text-emerald-300 ring-emerald-400/25" : "bg-amber-400/10 text-amber-200 ring-amber-400/25"
                    )}
                  >
                    {live ? "Live demo" : "Safe fallback"}
                  </span>
                </div>
                <p className="mt-2 text-[11.5px] leading-snug text-slate-500">
                  {live
                    ? "Live MongoDB Atlas, Cognee, Claude, Coder and You.com. Brokerage stays paper unless configured."
                    : "Isolated in-memory store, local graph memory, deterministic agents and paper fills. Nothing reaches live services."}
                </p>
                <div className="mt-2.5">
                  {session.user ? (
                    <button
                      type="button"
                      onClick={() => void signOut()}
                      disabled={signingOut}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] text-slate-300 ring-1 ring-white/[0.08] transition-colors hover:bg-white/[0.04] disabled:opacity-60"
                    >
                      {signingOut ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <LogOut className="h-3.5 w-3.5" />}
                      Sign out
                    </button>
                  ) : session.loginAvailable ? (
                    <button
                      type="button"
                      onClick={signIn}
                      className="inline-flex h-8 w-full items-center justify-center gap-2 rounded-lg bg-slate-100 px-3 text-[13px] font-semibold text-slate-900 transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/60"
                    >
                      <Github className="h-4 w-4" /> Sign in with GitHub
                    </button>
                  ) : session.loginRequired ? (
                    <p className="text-[11.5px] text-amber-200/80">GitHub login is not configured on this deployment.</p>
                  ) : null}
                </div>
              </>
            )}
          </div>

          {/* Demo scenarios */}
          <SectionLabel>Demo</SectionLabel>
          {deskMode ? (
            <MenuItem
              icon={desk.demoBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin text-cyan-300" /> : <Play className="h-3.5 w-3.5 text-cyan-300" />}
              label="Run full demo flow"
              hint="Reset → connectors → Cognee recall → signal → deliberation, stopping at the PM gate"
              disabled={desk.demoBusy || desk.resetBusy}
              onClick={() => {
                desk.runFullDemo();
                close();
              }}
            />
          ) : (
            <>
              <MenuItem
                icon={
                  running && ws.review.kind === "autonomous" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-300" />
                  ) : (
                    <Zap className="h-3.5 w-3.5 text-emerald-300" />
                  )
                }
                label={`Auto-trade (≤ ${cap})`}
                hint={ws.mandate.enabled ? "Agents buy NVDA on their own inside the safe-limit mandate" : "Autonomy is paused in Safe Limits"}
                disabled={running || !ws.mandate.enabled}
                onClick={() => {
                  onBeforeScenario();
                  void ws.runAutonomousTrade();
                  close();
                }}
              />
              <MenuItem
                icon={
                  running && ws.review.kind === "escalated" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-300" />
                  ) : (
                    <ShieldAlert className="h-3.5 w-3.5 text-amber-300" />
                  )
                }
                label="Escalated block ($231k)"
                hint="Full NVDA deliberation that exceeds the safe limit and waits for you"
                disabled={running}
                onClick={() => {
                  onBeforeScenario();
                  void ws.runReview();
                  close();
                }}
              />
            </>
          )}

          {deskMode && (
            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={desk.forceFallback}
              onClick={() => desk.setForceFallback(!desk.forceFallback)}
              className="flex w-full items-start gap-2.5 rounded-lg px-2 py-2 text-left transition-colors hover:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/50"
            >
              <ShieldHalf className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] text-slate-100">Force safe fallback</span>
                <span className="mt-0.5 block text-[11.5px] leading-snug text-slate-500">
                  Interactive actions use deterministic adapters even when live
                </span>
              </span>
              <span
                aria-hidden
                className={cx(
                  "mt-0.5 inline-flex h-[18px] w-[30px] shrink-0 items-center rounded-full transition-colors",
                  desk.forceFallback ? "bg-amber-500" : "bg-slate-600"
                )}
              >
                <span
                  className={cx(
                    "inline-block h-[14px] w-[14px] rounded-full bg-white transition-transform",
                    desk.forceFallback ? "translate-x-[14px]" : "translate-x-[2px]"
                  )}
                />
              </span>
            </button>
          )}

          <div className="my-1.5 border-t border-white/[0.06]" />
          <MenuItem
            tone="danger"
            icon={resetting ? <Loader2 className="h-3.5 w-3.5 animate-spin text-rose-300" /> : <RotateCcw className="h-3.5 w-3.5 text-rose-300" />}
            label={resetting ? "Resetting…" : confirmReset ? "Click again to confirm reset" : "Reset demo"}
            hint={live ? "Clears board, tickets and ledger in the live store" : "Clears your safe-fallback board, tickets and ledger"}
            disabled={resetting || (deskMode && desk.demoBusy)}
            onClick={() => {
              if (!confirmReset) return setConfirmReset(true);
              setConfirmReset(false);
              if (deskMode) desk.resetDemo();
              else void ws.reset();
              close();
            }}
          />
        </div>
      )}
    </div>
  );
}
