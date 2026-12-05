"use client";

import { AlertCircle, ArrowRight, Check, Hash, Loader2, Play, Plus, ShieldAlert, ShieldCheck, X, Zap } from "lucide-react";
import Link from "next/link";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { BoardChannelSlug, BoardMessageDocument, TradeTicketDocument } from "@/lib/contracts";
import { DEFAULT_HUMAN_PM, EQUITY_ANALYST_ACTOR, RISK_OFFICER_ACTOR } from "@/lib/contracts";
import { Composer } from "./Composer";
import { MessageItem } from "./MessageItem";
import { Avatar, TypingIndicator, cx } from "./primitives";
import { ThreadPanel } from "./ThreadPanel";
import { capLabel } from "./autonomyApi";
import { MandateContext } from "./mandateContext";
import type { ReviewStepStatus, Workspace } from "./useWorkspace";

const CHANNEL_ORDER: BoardChannelSlug[] = ["desk-equities", "risk-compliance", "executions"];

const CHANNEL_BLURB: Record<BoardChannelSlug, string> = {
  "desk-equities": "Agents propose trades here, cite their memory, and wait for your call.",
  "risk-compliance": "Policy checks, sizing limits and drawdown audits.",
  executions: "Approved orders, fills and paper-trade receipts.",
};

const CHANNEL_CHIPS = [
  "Buy 400 NVDA within safe limits",
  "Why did you escalate the $231k NVDA block?",
  "What does Cognee recall from FIX #88412?",
  "Can you approve this escalated ticket for me?",
];

const OTHER_CHANNEL_CHIPS = [
  "Why did you escalate the $231k NVDA block?",
  "What did the prompt-injection firewall catch?",
];

const sameDay = (a: string, b: string) => a.slice(0, 10) === b.slice(0, 10);
function dayLabel(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return "Today";
  return d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
}

interface Props {
  ws: Workspace;
  onOpenAudit: (ticketId: string | null) => void;
  onSwitchToDesk: () => void;
}

export function SlackWorkspace({ ws, onOpenAudit, onSwitchToDesk }: Props) {
  const [channel, setChannel] = useState<BoardChannelSlug>("desk-equities");
  const [threadId, setThreadId] = useState<string | null>(null);
  const [phase, setPhase] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);

  /* ── derived ── */

  const { roots, repliesByRoot, rootCounts } = useMemo(() => {
    const roots: BoardMessageDocument[] = [];
    const repliesByRoot = new Map<string, BoardMessageDocument[]>();
    const rootCounts: Record<string, number> = {};
    for (const m of ws.messages) {
      if (m.parentId === null) {
        rootCounts[m.channelSlug] = (rootCounts[m.channelSlug] ?? 0) + 1;
        if (m.channelSlug === channel) roots.push(m);
      } else {
        const list = repliesByRoot.get(m.parentId) ?? [];
        list.push(m);
        repliesByRoot.set(m.parentId, list);
      }
    }
    return { roots, repliesByRoot, rootCounts };
  }, [ws.messages, channel]);

  const ticketFor = useCallback(
    (m: BoardMessageDocument): TradeTicketDocument | undefined =>
      ws.tickets.find((t) => t.threadRootMessageId === m.messageId) ??
      (m.attachedTicketId ? ws.tickets.find((t) => t.ticketId === m.attachedTicketId) : undefined),
    [ws.tickets]
  );

  const threadRoot = threadId ? ws.messages.find((m) => m.messageId === threadId) ?? null : null;
  const cap = capLabel(ws.mandate.maxAutoNotionalUsd);
  const sourceCount = new Set(ws.drops.map((d) => d.sourceType)).size;
  const awaiting = ws.tickets.filter((t) => t.status === "DELIBERATED").length;

  const channelTyping = ws.typing.some((t) => t.channelSlug === channel && t.parentId === null);
  const threadTyping = threadId !== null && ws.typing.some((t) => t.parentId === threadId);
  const channelNotices = ws.notices.filter((n) => n.channelSlug === channel && n.parentId === null);
  const threadNotices = ws.notices.filter((n) => threadId !== null && n.parentId === threadId);
  const showReview = channel === "desk-equities" && (ws.review.running || ws.review.detail || ws.review.error);

  /* ── effects ── */

  useEffect(() => {
    if (!channelTyping) return;
    setPhase(0);
    const t = setInterval(() => setPhase((p) => p + 1), 2400);
    return () => clearInterval(t);
  }, [channelTyping]);

  // Keep the stream pinned to the newest message unless the reader scrolled up.
  useEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [roots.length, channelTyping, channelNotices.length, ws.review, ws.tickets]);

  useEffect(() => {
    stick.current = true;
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [channel]);

  // A thread from another channel or a vanished root (after reset) closes cleanly.
  useEffect(() => {
    if (threadId && ws.loaded && !threadRoot) setThreadId(null);
  }, [threadId, threadRoot, ws.loaded]);

  const switchChannel = (slug: BoardChannelSlug) => {
    setChannel(slug);
    setThreadId(null);
  };

  /* ── render ── */

  const shownTickets = new Set<string>();

  return (
    <MandateContext.Provider value={ws.mandate}>
    <div className="flex min-h-0 flex-1">
      {/* Sidebar */}
      <nav aria-label="Workspace" className="hidden w-[248px] shrink-0 flex-col border-r border-white/[0.05] bg-[#0b0e14] md:flex">
        <div className="border-b border-white/[0.05] px-4 py-3.5">
          <p className="text-[15px] font-semibold tracking-[-0.01em] text-slate-100">Apex Ridge Trading</p>
          <p className="mt-0.5 text-[12.5px] text-slate-500">Governed Agent Desk</p>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-2 py-3 [scrollbar-width:thin]">
          <p className="px-2 pb-1 text-[12px] font-medium text-slate-500">Channels</p>
          <ul>
            {CHANNEL_ORDER.map((slug) => {
              const activeCh = slug === channel;
              const count = rootCounts[slug] ?? 0;
              return (
                <li key={slug}>
                  <button
                    type="button"
                    onClick={() => switchChannel(slug)}
                    aria-current={activeCh ? "page" : undefined}
                    className={cx(
                      "flex w-full items-center gap-2 rounded-md px-2 py-[7px] text-left text-[14px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/50",
                      activeCh ? "bg-cyan-400/[0.1] font-medium text-slate-50" : "text-slate-400 hover:bg-white/[0.04] hover:text-slate-200"
                    )}
                  >
                    <Hash className={cx("h-3.5 w-3.5 shrink-0", activeCh ? "text-cyan-300" : "text-slate-500")} />
                    <span className="flex-1 truncate">{slug}</span>
                    {count > 0 && <span className="text-[11.5px] tabular-nums text-slate-500">{count}</span>}
                  </button>
                </li>
              );
            })}
          </ul>

          <p className="px-2 pb-1 pt-5 text-[12px] font-medium text-slate-500">Agents &amp; team</p>
          <ul className="space-y-0.5">
            {[
              { actor: DEFAULT_HUMAN_PM, name: "Markel (You)", sub: "Portfolio Manager · Approval Authority", human: true },
              { actor: EQUITY_ANALYST_ACTOR, name: "Equity Analyst", sub: "Claude + Coder Verified", human: false },
              { actor: RISK_OFFICER_ACTOR, name: "Risk Officer", sub: "Claude + Coder Verified", human: false },
            ].map((member) => (
              <li key={member.actor.actorId} className="flex items-center gap-2.5 rounded-md px-2 py-1.5">
                <span className="relative">
                  <Avatar actor={member.actor} size="sm" />
                  {member.human ? (
                    <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-emerald-400 ring-2 ring-[#0b0e14]" />
                  ) : (
                    <span className="absolute -bottom-1 -right-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-[#0b0e14]">
                      <ShieldCheck className="h-3 w-3 text-cyan-300" strokeWidth={2.4} />
                    </span>
                  )}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-[13.5px] text-slate-200">{member.name}</span>
                  <span className="block truncate text-[11.5px] text-slate-500">{member.sub}</span>
                </span>
              </li>
            ))}
          </ul>

          <div className="mx-2 mt-5 rounded-lg border border-white/[0.06] bg-white/[0.015] px-3 py-2.5">
            <p className="text-[13px] text-slate-300">
              <span className="tabular-nums text-slate-100">{sourceCount}</span> {sourceCount === 1 ? "source" : "sources"} connected
              {ws.drops.length > 0 && <span className="text-slate-500"> · {ws.drops.length} drops</span>}
            </p>
            <Link
              href="/onboarding"
              className="mt-1 inline-flex items-center gap-1 text-[12.5px] font-medium text-cyan-300 hover:text-cyan-200 focus-visible:outline-none focus-visible:underline"
            >
              <Plus className="h-3.5 w-3.5" /> Connect Sources
            </Link>
          </div>
        </div>

        <div className="space-y-1.5 border-t border-white/[0.05] p-3">
          <button
            type="button"
            onClick={() => {
              switchChannel("desk-equities");
              void ws.runAutonomousTrade();
            }}
            disabled={ws.review.running || !ws.mandate.enabled}
            title={
              ws.mandate.enabled
                ? `Agents buy 500 NVDA on their own if it fits your ${cap} pre-authorized mandate`
                : "Autonomous execution is paused in Safe Limits"
            }
            className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 px-3 text-[13.5px] font-semibold text-emerald-950 shadow-[0_2px_10px_-3px_rgba(16,185,129,0.5)] transition-colors hover:bg-emerald-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0b0e14] disabled:cursor-not-allowed disabled:bg-emerald-500/30 disabled:text-emerald-100/60 disabled:shadow-none"
          >
            {ws.review.running && ws.review.kind === "autonomous" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Zap className="h-3.5 w-3.5" strokeWidth={2.4} />
            )}
            <span className="truncate">
              {ws.review.running && ws.review.kind === "autonomous" ? "Agents trading…" : `Auto-Trade (≤ ${cap})`}
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              switchChannel("desk-equities");
              void ws.runReview();
            }}
            disabled={ws.review.running}
            title="Full NVDA deliberation: the $231,200 block exceeds the safe limit and escalates to you"
            className="flex h-9 w-full items-center justify-center gap-2 rounded-lg px-3 text-[13px] font-medium text-slate-300 ring-1 ring-white/[0.08] transition-colors hover:bg-white/[0.04] hover:text-slate-100 focus-visible:outline-none focus-visible:ring-cyan-300/50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {ws.review.running && ws.review.kind === "escalated" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-300" />
            ) : (
              <ShieldAlert className="h-3.5 w-3.5 text-amber-300/80" />
            )}
            <span className="truncate">
              {ws.review.running && ws.review.kind === "escalated" ? "Agents deliberating…" : "Escalated Block ($231k)"}
            </span>
          </button>
          {!ws.mandate.enabled && (
            <p className="px-1 pt-0.5 text-center text-[11.5px] text-amber-200/70">Autonomy paused in Safe Limits</p>
          )}
        </div>
      </nav>

      {/* Main + thread */}
      <div className="relative flex min-h-0 min-w-0 flex-1">
        <section aria-label={`# ${channel}`} className="flex min-h-0 min-w-0 flex-1 flex-col bg-[#0f131b]">
          <header className="flex min-h-[56px] shrink-0 items-center gap-3 border-b border-white/[0.05] px-5 py-2">
            <div className="min-w-0 flex-1">
              <h1 className="flex items-center gap-1 text-[15.5px] font-semibold text-slate-100">
                <Hash className="h-4 w-4 text-slate-500" />
                <select
                  aria-label="Channel"
                  value={channel}
                  onChange={(e) => switchChannel(e.target.value as BoardChannelSlug)}
                  className="bg-transparent outline-none md:hidden"
                >
                  {CHANNEL_ORDER.map((slug) => (
                    <option key={slug} value={slug} className="bg-[#151b26]">
                      {slug}
                    </option>
                  ))}
                </select>
                <span className="hidden md:inline">{channel}</span>
              </h1>
              <p className="truncate text-[12.5px] text-slate-500">{CHANNEL_BLURB[channel]}</p>
            </div>
            {awaiting > 0 && (
              <span className="hidden shrink-0 rounded-full bg-amber-400/10 px-2.5 py-1 text-[12px] font-medium text-amber-200 ring-1 ring-amber-400/20 sm:inline">
                {awaiting} awaiting your approval
              </span>
            )}
            <button
              type="button"
              onClick={onSwitchToDesk}
              className="hidden shrink-0 text-[12.5px] text-slate-500 underline decoration-slate-600 underline-offset-[3px] transition-colors hover:text-slate-300 hover:decoration-slate-400 lg:inline"
            >
              Switch to Desk Mode for raw pipeline &amp; graph
            </button>
          </header>

          <div
            ref={scroller}
            onScroll={(e) => {
              const el = e.currentTarget;
              stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
            }}
            className="min-h-0 flex-1 overflow-y-auto [scrollbar-color:#253041_transparent] [scrollbar-width:thin]"
          >
            <div className="mx-auto flex min-h-full max-w-[860px] flex-col justify-end px-5 pb-4 pt-6">
              {!ws.loaded && (
                <div className="space-y-5 py-6" aria-hidden>
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="flex gap-3">
                      <div className="h-9 w-9 animate-pulse rounded-full bg-white/[0.05]" />
                      <div className="flex-1 space-y-2 pt-1">
                        <div className="h-3 w-32 animate-pulse rounded bg-white/[0.05]" />
                        <div className="h-3 w-3/4 animate-pulse rounded bg-white/[0.04]" />
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {ws.loaded && ws.boardError && roots.length === 0 && (
                <p role="alert" className="mb-4 rounded-lg bg-rose-400/[0.07] px-4 py-3 text-[13.5px] text-rose-200 ring-1 ring-rose-400/15">
                  Couldn&apos;t load the board: {ws.boardError}. Retrying every few seconds.
                </p>
              )}

              {ws.loaded && roots.length === 0 && !showReview && !channelTyping && (
                <div className="mx-auto mb-6 w-full max-w-[520px] rounded-2xl border border-white/[0.07] bg-[#151b26] px-6 py-7">
                  <h2 className="text-[18px] font-semibold tracking-[-0.01em] text-slate-50">
                    {channel === "desk-equities" ? "Your desk is quiet" : `Nothing in #${channel} yet`}
                  </h2>
                  <p className="mt-2 text-[14px] leading-relaxed text-slate-400">
                    {channel === "desk-equities"
                      ? `Connect your firm's sources, or let the analyst and risk agents review today's NVDA catalyst. Trades within your ${cap} safe limit fill on their own; anything larger waits here for your approval.`
                      : "Activity lands here once the desk agents start working. Start with an NVDA review in #desk-equities."}
                  </p>
                  <div className="mt-5 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        switchChannel("desk-equities");
                        void ws.runReview();
                      }}
                      className="inline-flex h-10 items-center gap-2 rounded-lg bg-cyan-400 px-4 text-[13.5px] font-semibold text-cyan-950 transition-colors hover:bg-cyan-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200 focus-visible:ring-offset-2 focus-visible:ring-offset-[#151b26]"
                    >
                      <Play className="h-3.5 w-3.5" /> Run NVDA Analyst Review
                    </button>
                    {ws.mandate.enabled && (
                      <button
                        type="button"
                        onClick={() => {
                          switchChannel("desk-equities");
                          void ws.runAutonomousTrade();
                        }}
                        className="inline-flex h-10 items-center gap-2 rounded-lg px-4 text-[13.5px] font-medium text-emerald-200 ring-1 ring-emerald-400/25 transition-colors hover:bg-emerald-400/[0.07] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300/60"
                      >
                        <Zap className="h-3.5 w-3.5" /> Auto-Execute ≤ {cap}
                      </button>
                    )}
                    <Link
                      href="/onboarding"
                      className="inline-flex h-10 items-center gap-1.5 rounded-lg px-4 text-[13.5px] font-medium text-slate-200 ring-1 ring-white/[0.1] transition-colors hover:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/50"
                    >
                      Start Org Onboarding <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>
              )}

              {roots.map((m, i) => {
                const prev = roots[i - 1];
                const newDay = !prev || !sameDay(prev.createdAt, m.createdAt);
                const replies = repliesByRoot.get(m.messageId) ?? [];
                let ticket = ticketFor(m);
                if (ticket && shownTickets.has(ticket.ticketId)) ticket = undefined;
                if (ticket) shownTickets.add(ticket.ticketId);
                const compact =
                  !newDay &&
                  prev !== undefined &&
                  !ticket &&
                  (repliesByRoot.get(prev.messageId)?.length ?? 0) === 0 &&
                  prev.author.actorId === m.author.actorId &&
                  new Date(m.createdAt).getTime() - new Date(prev.createdAt).getTime() < 5 * 60_000;
                return (
                  <Fragment key={m.messageId}>
                    {newDay && (
                      <div className="my-3 flex items-center gap-3" role="separator">
                        <span className="h-px flex-1 bg-white/[0.06]" />
                        <span className="rounded-full border border-white/[0.07] px-3 py-0.5 text-[12px] font-medium text-slate-400">
                          {dayLabel(m.createdAt)}
                        </span>
                        <span className="h-px flex-1 bg-white/[0.06]" />
                      </div>
                    )}
                    <MessageItem
                      message={m}
                      compact={compact}
                      pending={ws.pendingIds.has(m.messageId)}
                      replies={replies}
                      ticket={ticket}
                      ticketBusy={ticket ? ws.ticketBusy[ticket.ticketId] : undefined}
                      onDecide={(t, d) => void ws.transition(t, d)}
                      onOpenAudit={(id) => onOpenAudit(id)}
                      onOpenThread={setThreadId}
                      highlighted={threadId === m.messageId}
                    />
                  </Fragment>
                );
              })}

              {showReview && (
                <div className="mt-4 max-w-[560px] rounded-xl border border-white/[0.07] bg-[#151b26] px-4 py-3.5" role="status" aria-live="polite">
                  <div className="flex items-center justify-between gap-3">
                    <p className="flex items-center gap-2 text-[13.5px] font-medium text-slate-100">
                      {ws.review.kind === "autonomous" ? "Autonomous NVDA trade" : "NVDA escalated block"}
                      {ws.review.outcome === "filled" && (
                        <span className="rounded-full bg-emerald-400/10 px-2 py-px text-[11px] font-semibold text-emerald-300 ring-1 ring-emerald-400/25">
                          Autonomous Fill
                        </span>
                      )}
                      {ws.review.outcome === "escalated" && (
                        <span className="rounded-full bg-amber-400/10 px-2 py-px text-[11px] font-semibold text-amber-200 ring-1 ring-amber-400/25">
                          Escalated to you
                        </span>
                      )}
                    </p>
                    {!ws.review.running && (
                      <button type="button" onClick={ws.dismissReview} aria-label="Dismiss" className="text-slate-500 hover:text-slate-200">
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                  <ol className="mt-2.5 space-y-1.5">
                    {ws.review.steps.map((st) => (
                      <ReviewStep key={st.key} label={st.label} status={st.status} />
                    ))}
                  </ol>
                  {ws.review.detail && <p className="mt-2.5 text-[13px] text-slate-400">{ws.review.detail}</p>}
                  {ws.review.error && (
                    <p className="mt-2.5 flex items-start gap-2 text-[13px] text-rose-200">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>
                        {ws.review.error}{" "}
                        <button
                          type="button"
                          onClick={() => void (ws.review.kind === "autonomous" ? ws.runAutonomousTrade() : ws.runReview())}
                          className="font-medium text-rose-100 underline underline-offset-2"
                        >
                          Try again
                        </button>
                      </span>
                    </p>
                  )}
                </div>
              )}

              {channelNotices.map((n) => (
                <div key={n.id} role="alert" className="mt-3 flex max-w-[560px] items-start gap-2 rounded-lg bg-rose-400/[0.07] px-3 py-2 text-[13px] text-rose-200 ring-1 ring-rose-400/15">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span className="flex-1">{n.text}</span>
                  <button type="button" onClick={() => ws.dismissNotice(n.id)} aria-label="Dismiss" className="text-rose-300/70 hover:text-rose-100">
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}

              {channelTyping && <TypingIndicator phase={phase} />}
            </div>
          </div>

          <div className="mx-auto w-full max-w-[860px] shrink-0 px-5 pb-4 pt-2">
            <Composer
              placeholder={`Message #${channel} or ask @analyst / @risk…`}
              chips={channel === "desk-equities" ? CHANNEL_CHIPS : OTHER_CHANNEL_CHIPS}
              busy={channelTyping}
              onSend={(text) => {
                stick.current = true;
                void ws.sendMessage(channel, text, null);
              }}
            />
          </div>
        </section>

        {threadRoot && (
          <ThreadPanel
            channelSlug={threadRoot.channelSlug}
            root={threadRoot}
            replies={repliesByRoot.get(threadRoot.messageId) ?? []}
            ticket={ticketFor(threadRoot)}
            ticketBusy={(() => {
              const t = ticketFor(threadRoot);
              return t ? ws.ticketBusy[t.ticketId] : undefined;
            })()}
            pendingIds={ws.pendingIds}
            typing={threadTyping}
            notices={threadNotices}
            onDismissNotice={ws.dismissNotice}
            onSend={(text) => void ws.sendMessage(threadRoot.channelSlug, text, threadRoot.messageId)}
            onDecide={(t, d) => void ws.transition(t, d)}
            onOpenAudit={(id) => onOpenAudit(id)}
            onClose={() => setThreadId(null)}
          />
        )}
      </div>
    </div>
    </MandateContext.Provider>
  );
}

function ReviewStep({ label, status }: { label: string; status: ReviewStepStatus }) {
  return (
    <li className="flex items-center gap-2.5 text-[13px]">
      <span className="flex h-4 w-4 items-center justify-center">
        {status === "running" ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin text-cyan-300" />
        ) : status === "done" ? (
          <Check className="h-3.5 w-3.5 text-emerald-300" strokeWidth={2.6} />
        ) : status === "error" ? (
          <AlertCircle className="h-3.5 w-3.5 text-rose-300" />
        ) : (
          <span className={cx("h-1.5 w-1.5 rounded-full", status === "skipped" ? "bg-slate-500" : "bg-slate-700")} />
        )}
      </span>
      <span className={cx(status === "pending" ? "text-slate-500" : status === "error" ? "text-rose-200" : "text-slate-300")}>
        {label}
        {status === "skipped" && <span className="text-slate-500"> · already connected</span>}
      </span>
    </li>
  );
}
