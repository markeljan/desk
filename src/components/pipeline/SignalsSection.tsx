"use client";

import {
  ArrowRight,
  Bot,
  Database,
  Eye,
  Network,
  RefreshCw,
  ScrollText,
  Shield,
  ShieldAlert,
  Sparkles,
  TrendingDown,
  TrendingUp,
  type LucideIcon,
} from "lucide-react";
import { useMemo, useState } from "react";
import type {
  AlphaSignalDocument,
  SanitizedDropDocument,
  SignalDirection,
  SignalStatus,
  TradeTicketDocument,
} from "@/lib/contracts";
import { clamp01, fmtInt, fmtRatioPct, fmtTime, shortId, truncate } from "@/components/desk/format";
import { busyKey, isDeliberating, type SignalsSectionProps } from "@/components/desk/types";
import {
  Badge,
  Button,
  Chip,
  EmptyState,
  InlineError,
  LifecycleBadge,
  Num,
  ProgressRail,
  SURFACE_CARD,
  SectionHeader,
  Skeleton,
  TONE_SOFT,
  cn,
  type Tone,
} from "@/components/desk/ui";

/* ───────────────────────────── constants ───────────────────────────── */

const SYNTH_TICKER = "NVDA";
const THESIS_CLAMP_CHARS = 220;
const INSIGHT_MAX_CHARS = 70;
const MAX_SOURCE_DROPS = 3;
const SCRUTINY_PATTERN = /3\.2|scrutiny|drawdown/i;
/** Splits policy text around `Policy §3.2` / `§3.2` tokens (captured → odd indexes). */
const POLICY_TOKEN_PATTERN = /((?:Policy\s*)?§\s?\d+(?:\.\d+)*)/gi;

const DIRECTION_STYLE: Record<SignalDirection, { tone: Tone; icon: LucideIcon }> = {
  LONG: { tone: "emerald", icon: TrendingUp },
  SHORT: { tone: "rose", icon: TrendingDown },
  HEDGE: { tone: "amber", icon: Shield },
  WATCH: { tone: "zinc", icon: Eye },
};

const STATUS_STYLE: Record<SignalStatus, { tone: Tone; label: string; pulse: boolean }> = {
  active: { tone: "zinc", label: "Active", pulse: false },
  deliberating: { tone: "amber", label: "Deliberating", pulse: true },
  ticketed: { tone: "emerald", label: "Ticketed", pulse: false },
  dismissed: { tone: "zinc", label: "Dismissed", pulse: false },
};

/* ───────────────────────────── helpers ───────────────────────────── */

/** ISO-8601 strings sort lexicographically; newest first, missing dates last. */
function byNewest<T extends { createdAt: string }>(a: T, b: T): number {
  return a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0;
}

/**
 * Drop used to ground the synthesized signal: newest NVDA catalyst
 * (market wire / You.com), else newest NVDA drop of any kind.
 */
function pickGroundingDropId(drops: SanitizedDropDocument[]): string | undefined {
  const matching = drops
    .filter((drop) => drop.tickers.some((ticker) => ticker.toUpperCase() === SYNTH_TICKER))
    .sort(byNewest);
  const catalyst = matching.find((drop) => drop.sourceType === "market_wire" || drop.sourceType === "you_news");
  return (catalyst ?? matching[0])?.dropId;
}

function convictionFillClass(conviction: number): string {
  if (conviction >= 0.7) return "bg-emerald-500";
  if (conviction >= 0.4) return "bg-amber-500";
  return "bg-zinc-500";
}

/** Renders policy text with `Policy §x.y` tokens in monospace semibold. */
function PolicyText({ text }: { text: string }) {
  const parts = text.split(POLICY_TOKEN_PATTERN);
  return (
    <>
      {parts.map((part, index) =>
        index % 2 === 1 ? (
          <span key={index} className="desk-num font-semibold text-amber-200">
            {part}
          </span>
        ) : (
          <span key={index}>{part}</span>
        )
      )}
    </>
  );
}

/* ───────────────────────────── conviction meter ───────────────────────────── */

function ConvictionBar({ conviction }: { conviction: number }) {
  const value = clamp01(conviction);
  const percent = Math.round(value * 100);
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <span className="desk-label shrink-0">Conviction</span>
      <div
        role="meter"
        aria-label="Signal conviction"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={`${percent}%`}
        className="relative h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-zinc-800"
      >
        <div
          className={cn("absolute inset-y-0 left-0 rounded-full transition-[width] duration-500", convictionFillClass(value))}
          style={{ width: `${value * 100}%` }}
        />
        <span aria-hidden className="absolute inset-y-0 left-1/4 w-px bg-[#151b23]" />
        <span aria-hidden className="absolute inset-y-0 left-1/2 w-px bg-[#151b23]" />
        <span aria-hidden className="absolute inset-y-0 left-3/4 w-px bg-[#151b23]" />
      </div>
      <Num className="w-10 shrink-0 text-right text-[13px] font-semibold text-zinc-100">{fmtRatioPct(value)}</Num>
    </div>
  );
}

/* ───────────────────────────── signal card ───────────────────────────── */

function SignalCard({
  signal,
  ticket,
  dropNameById,
  deliberating,
  anyDeliberating,
  onSendToAgents,
  onQueryMemory,
  onOpenDrop,
  onFocusTicket,
}: {
  signal: AlphaSignalDocument;
  ticket: TradeTicketDocument | undefined;
  dropNameById: ReadonlyMap<string, string>;
  deliberating: boolean;
  anyDeliberating: boolean;
  onSendToAgents: SignalsSectionProps["onSendToAgents"];
  onQueryMemory: SignalsSectionProps["onQueryMemory"];
  onOpenDrop: SignalsSectionProps["onOpenDrop"];
  onFocusTicket: SignalsSectionProps["onFocusTicket"];
}) {
  const [thesisOpen, setThesisOpen] = useState(false);

  const direction = DIRECTION_STYLE[signal.direction];
  const status = STATUS_STYLE[deliberating ? "deliberating" : signal.status];
  const scrutiny = signal.policyFlags.some((flag) => SCRUTINY_PATTERN.test(flag));
  const thesisIsLong = signal.thesis.length > THESIS_CLAMP_CHARS;
  const sourceDrops = signal.sourceDropIds.slice(0, MAX_SOURCE_DROPS);
  const hiddenSourceDrops = signal.sourceDropIds.length - sourceDrops.length;

  const sendToAgents = () => {
    void onSendToAgents(signal);
  };

  return (
    <article
      id={`signal-${signal.signalId}`}
      aria-label={`${signal.ticker} ${signal.direction} alpha signal`}
      className={cn(SURFACE_CARD, "min-w-0 space-y-2.5 p-3", scrutiny ? "border-l-2 border-l-amber-500/60" : "")}
    >
      {/* 1 · header */}
      <header className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5">
        <Num className="text-[18px] font-bold leading-none text-zinc-50">{signal.ticker}</Num>
        <Badge tone={direction.tone} icon={direction.icon}>
          {signal.direction}
        </Badge>
        <Badge tone={status.tone} dot pulse={status.pulse}>
          {status.label}
        </Badge>
        {scrutiny ? (
          <Badge
            tone="amber"
            icon={ShieldAlert}
            title="Policy §3.2: post-drawdown single-name cap + mandatory stop-loss apply to this ticker"
          >
            Enhanced Risk Scrutiny
          </Badge>
        ) : null}
        <Num className="ml-auto shrink-0 text-[11px] text-zinc-500">{fmtTime(signal.createdAt)}</Num>
      </header>

      {/* 2 · conviction */}
      <ConvictionBar conviction={signal.conviction} />

      {/* 3 · headline + thesis */}
      <div className="min-w-0 space-y-1">
        {signal.headline ? (
          <h3 className="break-words text-[13px] font-semibold leading-[18px] text-zinc-100">{signal.headline}</h3>
        ) : null}
        {signal.thesis ? (
          <p
            className={cn(
              "whitespace-pre-wrap break-words text-[12.5px] leading-[19px] text-zinc-300",
              thesisIsLong && !thesisOpen ? "line-clamp-3" : ""
            )}
          >
            {signal.thesis}
          </p>
        ) : null}
        {thesisIsLong ? (
          <button
            type="button"
            aria-expanded={thesisOpen}
            onClick={() => setThesisOpen((open) => !open)}
            className="rounded text-[11px] font-medium text-cyan-400 transition-colors hover:text-cyan-300"
          >
            {thesisOpen ? "Collapse" : "Show full thesis"}
          </button>
        ) : null}
      </div>

      {/* 4 · cognee memory insights */}
      {signal.memoryInsights.length > 0 ? (
        <div className="min-w-0">
          <div className="desk-label">Cognee Memory Insights</div>
          <div className="mt-1 flex min-w-0 flex-wrap gap-1.5">
            {signal.memoryInsights.map((insight, index) => (
              <Chip
                key={`${index}:${insight}`}
                tone="cyan"
                icon={Network}
                title={`${insight}\nClick to query the memory graph`}
                onClick={() => onQueryMemory(insight)}
              >
                {truncate(insight, INSIGHT_MAX_CHARS)}
              </Chip>
            ))}
          </div>
        </div>
      ) : null}

      {/* 5 · policy warnings */}
      {signal.policyFlags.length > 0 ? (
        <div className="min-w-0">
          <div className="desk-label">Policy Warnings</div>
          <div className="mt-1 space-y-1">
            {signal.policyFlags.map((flag, index) => (
              <div
                key={`${index}:${flag}`}
                className={cn(
                  "flex min-w-0 items-start gap-1.5 rounded-[4px] border px-2 py-1 text-[11.5px] leading-4",
                  TONE_SOFT.amber
                )}
              >
                <ScrollText aria-hidden className="mt-0.5 h-3 w-3 shrink-0" strokeWidth={2.2} />
                <span className="min-w-0 break-words">
                  <PolicyText text={flag} />
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* 6 · provenance + mode badges */}
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        {signal.llmMode === "claude_live" ? (
          <Badge tone="emerald" icon={Bot} title="Thesis synthesized by live Claude">
            Claude · Live
          </Badge>
        ) : (
          <Badge tone="amber" icon={Bot} title="Thesis produced by the deterministic fallback synthesizer">
            Deterministic · Fallback
          </Badge>
        )}
        {signal.memoryMode === "cognee_live" ? (
          <Badge tone="cyan" icon={Network} title="Recall served by the live Cognee knowledge graph">
            Cognee Graph · Live
          </Badge>
        ) : (
          <Badge tone="amber" icon={Network} title="Recall served by the local entity-edge graph fallback">
            Local Graph · Fallback
          </Badge>
        )}
        {sourceDrops.map((dropId) => (
          <Chip
            key={dropId}
            tone="zinc"
            mono
            icon={Database}
            title={`Open source drop ${dropId} in the pipeline feed`}
            onClick={() => onOpenDrop(dropId)}
          >
            {truncate(dropNameById.get(dropId) ?? shortId(dropId), 26)}
          </Chip>
        ))}
        {hiddenSourceDrops > 0 ? (
          <Num className="text-[10.5px] text-zinc-500">+{fmtInt(hiddenSourceDrops)}</Num>
        ) : null}
        <Num className="ml-auto shrink-0 text-[10.5px] text-zinc-600" title={signal.signalId}>
          {shortId(signal.signalId)}
        </Num>
      </div>

      {/* 7 · CTA */}
      <footer className="border-t border-zinc-800/80 pt-2.5">
        {deliberating ? (
          <div className="space-y-1.5" role="status">
            <Button variant="cyan" size="lg" loading disabled className="w-full">
              Desk agents deliberating in Coder workspaces…
            </Button>
            <ProgressRail tone="cyan" />
          </div>
        ) : ticket ? (
          <div className="flex min-w-0 items-center gap-1.5">
            <Button
              variant="outline"
              size="md"
              iconRight={ArrowRight}
              className="min-w-0 flex-1 justify-between"
              title={`Jump to ${ticket.ticketId} on the deliberation board`}
              onClick={() => onFocusTicket(ticket)}
            >
              <span className="flex min-w-0 items-center gap-2 overflow-hidden">
                <span className="shrink-0">View Ticket on Board</span>
                <Num className="min-w-0 truncate text-[11px] font-medium text-zinc-400">{shortId(ticket.ticketId)}</Num>
                <LifecycleBadge status={ticket.status} />
              </span>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              icon={RefreshCw}
              disabled={anyDeliberating}
              title="Send this signal to the desk agents again"
              onClick={sendToAgents}
            >
              Re-run deliberation
            </Button>
          </div>
        ) : (
          <div className="space-y-1.5">
            <Button
              variant="cyan"
              size="lg"
              icon={Bot}
              iconRight={ArrowRight}
              disabled={anyDeliberating}
              className="w-full border-cyan-400/70 bg-cyan-500/20 text-cyan-100 hover:bg-cyan-500/30"
              onClick={sendToAgents}
            >
              Send to Desk Agents
            </Button>
            <p className="text-[11px] leading-4 text-zinc-500">
              Analyst + Risk Officer agents deliberate on #desk-equities — they can propose, never execute.
            </p>
          </div>
        )}
      </footer>
    </article>
  );
}

/* ───────────────────────────── section ───────────────────────────── */

export function SignalsSection({
  signals,
  drops,
  tickets,
  loaded,
  error,
  busy,
  onSynthesize,
  onSendToAgents,
  onQueryMemory,
  onOpenDrop,
  onFocusTicket,
}: SignalsSectionProps) {
  const sortedSignals = useMemo(() => [...signals].sort(byNewest), [signals]);

  const dropNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const drop of drops) map.set(drop.dropId, drop.sourceName);
    return map;
  }, [drops]);

  /** Newest ticket per signal, so a re-run points at its latest ticket. */
  const ticketBySignalId = useMemo(() => {
    const map = new Map<string, TradeTicketDocument>();
    for (const ticket of [...tickets].sort(byNewest)) {
      if (ticket.signalId && !map.has(ticket.signalId)) map.set(ticket.signalId, ticket);
    }
    return map;
  }, [tickets]);

  const groundingDropId = useMemo(() => pickGroundingDropId(drops), [drops]);
  const anyDeliberating = isDeliberating(busy);
  const synthesizing = busy[busyKey.signal] === true;

  const synthesize = () => {
    void onSynthesize({ ticker: SYNTH_TICKER, dropId: groundingDropId });
  };

  return (
    <section className="space-y-2.5" aria-label="Alpha signals">
      <SectionHeader
        index="05"
        title="Alpha Signals"
        icon={Sparkles}
        tone="emerald"
        subtitle="Claude synthesis grounded in Cognee recall"
        right={
          <Num className="text-[11px] font-medium text-zinc-400" title="Alpha signals on the desk">
            {fmtInt(signals.length)}
          </Num>
        }
      />

      <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5">
        <Button variant="cyan" size="md" icon={Sparkles} loading={synthesizing} onClick={synthesize}>
          Synthesize {SYNTH_TICKER} Alpha Signal
        </Button>
        {drops.length > 0 ? (
          <span className="min-w-0 truncate text-[11.5px] text-zinc-500">
            Grounded in <Num className="font-medium text-zinc-300">{fmtInt(drops.length)}</Num>{" "}
            {drops.length === 1 ? "drop" : "drops"}
            {groundingDropId ? (
              <>
                {" · catalyst "}
                <Num className="text-zinc-400">
                  {truncate(dropNameById.get(groundingDropId) ?? shortId(groundingDropId), 28)}
                </Num>
              </>
            ) : null}
          </span>
        ) : (
          <span className="min-w-0 truncate text-[11.5px] text-amber-300/90">
            Sync connectors first for a grounded signal
          </span>
        )}
      </div>

      {synthesizing ? <ProgressRail tone="cyan" /> : null}

      {error ? <InlineError message={error} /> : null}

      {!loaded ? (
        <div className={cn(SURFACE_CARD, "space-y-2.5 p-3")} aria-hidden>
          <div className="flex items-center gap-2">
            <Skeleton className="h-5 w-14" />
            <Skeleton className="h-[18px] w-16" />
            <Skeleton className="ml-auto h-3 w-12" />
          </div>
          <Skeleton className="h-1.5 w-full" />
          <Skeleton className="h-3.5 w-4/5" />
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-2/3" />
          <Skeleton className="h-9 w-full" />
        </div>
      ) : sortedSignals.length === 0 ? (
        error ? null : (
          <EmptyState
            icon={Sparkles}
            title="No alpha signals yet"
            hint="Synthesize a signal once the blotter, policy and catalyst are in memory."
          />
        )
      ) : (
        <div className="space-y-2.5">
          {sortedSignals.map((signal) => (
            <SignalCard
              key={signal.signalId}
              signal={signal}
              ticket={ticketBySignalId.get(signal.signalId)}
              dropNameById={dropNameById}
              deliberating={busy[busyKey.deliberate(signal.signalId)] === true}
              anyDeliberating={anyDeliberating}
              onSendToAgents={onSendToAgents}
              onQueryMemory={onQueryMemory}
              onOpenDrop={onOpenDrop}
              onFocusTicket={onFocusTicket}
            />
          ))}
        </div>
      )}
    </section>
  );
}
