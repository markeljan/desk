"use client";

import { ClipboardList, MessagesSquare, Reply, Send, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_HUMAN_PM } from "@/lib/contracts";
import type {
  AlphaSignalDocument,
  BoardChannelSlug,
  BoardMessageDocument,
  FinancialEventType,
  TradeTicketDocument,
} from "@/lib/contracts";
import { CHANNEL_LABEL, EVENT_TYPE_LABEL } from "@/components/desk/format";
import { busyKey, type BusyMap, type DeliberationBoardPaneProps } from "@/components/desk/types";
import {
  ActorAvatar,
  Badge,
  Button,
  EmptyState,
  HumanPmBadge,
  INPUT_BASE,
  InlineError,
  LIFECYCLE_TONE,
  Num,
  ProgressRail,
  SURFACE_CARD,
  SectionHeader,
  Skeleton,
  Spinner,
  StatusDot,
  cn,
} from "@/components/desk/ui";
import { ThreadMessage } from "./board/ThreadMessage";
import { TradeTicketCard } from "./TradeTicketCard";

const CHANNEL_ORDER: readonly BoardChannelSlug[] = ["desk-equities", "risk-compliance", "executions"];

const CHANNEL_FALLBACK_DESCRIPTION: Record<BoardChannelSlug, string> = {
  "desk-equities": "Live equity catalysts, Cognee graph recall, and analyst trade proposals",
  "risk-compliance": "Mandate Policy §3.1–§3.4 checks, drawdown audits, and sizing governance",
  executions: "Human-approved executions, fill receipts, and immutable Financial Event log",
};

const STATUS_LEGEND_ORDER: readonly FinancialEventType[] = [
  "DELIBERATED",
  "PROPOSED",
  "APPROVED",
  "EXECUTED",
  "REJECTED",
  "EXECUTION_FAILED",
];

const VISIBLE_TICKET_COUNT = 3;
const FLASH_MS = 2600;

interface ThreadView {
  root: BoardMessageDocument;
  replies: BoardMessageDocument[];
}

function byCreatedAsc(a: BoardMessageDocument, b: BoardMessageDocument): number {
  return a.createdAt.localeCompare(b.createdAt);
}

/** Group a channel's messages into newest-first threads; orphans + nested replies stay attached. */
function buildThreads(messages: BoardMessageDocument[], channel: BoardChannelSlug): ThreadView[] {
  const inChannel = messages.filter((message) => message.channelSlug === channel);
  const byId = new Map<string, BoardMessageDocument>();
  for (const message of inChannel) byId.set(message.messageId, message);

  const rootIdOf = (message: BoardMessageDocument): string => {
    let current = message;
    // Walk up the parent chain; the depth guard also breaks accidental cycles.
    for (let depth = 0; depth < 24; depth += 1) {
      const parentId = current.parentId;
      if (parentId === null || parentId === current.messageId) break;
      const parent = byId.get(parentId);
      if (!parent) break;
      current = parent;
    }
    return current.messageId;
  };

  const threads = new Map<string, ThreadView>();
  const pendingReplies: Array<{ rootId: string; message: BoardMessageDocument }> = [];

  for (const message of inChannel) {
    const rootId = rootIdOf(message);
    if (rootId === message.messageId) {
      threads.set(rootId, { root: message, replies: [] });
    } else {
      pendingReplies.push({ rootId, message });
    }
  }
  for (const { rootId, message } of pendingReplies) {
    const thread = threads.get(rootId);
    if (thread) thread.replies.push(message);
    else threads.set(message.messageId, { root: message, replies: [] });
  }

  const result = Array.from(threads.values());
  for (const thread of result) thread.replies.sort(byCreatedAsc);
  result.sort((a, b) => b.root.createdAt.localeCompare(a.root.createdAt));
  return result;
}

/* ───────────────────────────── thread card ───────────────────────────── */

function ThreadCard({
  thread,
  channel,
  flash,
  busy,
  signalById,
  onPostMessage,
  onQueryMemory,
  onOpenDrop,
  onFocusTicket,
}: {
  thread: ThreadView;
  channel: BoardChannelSlug;
  flash: boolean;
  busy: BusyMap;
  signalById: Map<string, AlphaSignalDocument>;
  onPostMessage: DeliberationBoardPaneProps["onPostMessage"];
  onQueryMemory: (query: string) => void;
  onOpenDrop: (dropId: string) => void;
  onFocusTicket: (ticketId: string) => void;
}) {
  const { root, replies } = thread;
  const [replyOpen, setReplyOpen] = useState(false);
  const [replyText, setReplyText] = useState("");
  const posting = busy[busyKey.post(root.messageId)] === true;

  const submitReply = () => {
    const text = replyText.trim();
    if (text.length === 0 || posting) return;
    void onPostMessage(channel, text, root.messageId)
      .then((result) => {
        if (result) {
          setReplyText("");
          setReplyOpen(false);
        }
      })
      .catch(() => null);
  };

  const signalFor = (message: BoardMessageDocument) =>
    message.attachedSignalId ? signalById.get(message.attachedSignalId) : undefined;

  return (
    <article
      id={`thread-${root.messageId}`}
      aria-label={`Thread started by ${root.author.displayName}`}
      className={cn(SURFACE_CARD, "min-w-0 scroll-mt-3", flash ? "desk-animate-flash" : "")}
    >
      <div className="min-w-0 p-2.5">
        <ThreadMessage
          message={root}
          signal={signalFor(root)}
          onQueryMemory={onQueryMemory}
          onOpenDrop={onOpenDrop}
          onFocusTicket={onFocusTicket}
        />

        {replies.length > 0 ? (
          <div className="ml-3.5 mt-2.5 min-w-0 space-y-2.5 border-l border-zinc-800/80 pl-3.5">
            {replies.map((reply) => (
              <ThreadMessage
                key={reply.messageId}
                message={reply}
                isReply
                signal={signalFor(reply)}
                onQueryMemory={onQueryMemory}
                onOpenDrop={onOpenDrop}
                onFocusTicket={onFocusTicket}
              />
            ))}
          </div>
        ) : null}
      </div>

      <div className="min-w-0 border-t border-zinc-800/80 px-2.5 py-1.5">
        <div className="flex min-w-0 items-center justify-between gap-2">
          <Num className="text-[10.5px] text-zinc-500">
            {replies.length} {replies.length === 1 ? "reply" : "replies"}
          </Num>
          <Button
            variant="ghost"
            size="xs"
            icon={Reply}
            aria-expanded={replyOpen}
            onClick={() => setReplyOpen((current) => !current)}
          >
            {replyOpen ? "Cancel" : "Reply"}
          </Button>
        </div>

        {replyOpen ? (
          <div className="desk-animate-fade-in mt-1.5 min-w-0 space-y-1.5 pb-1">
            <textarea
              value={replyText}
              onChange={(event) => setReplyText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                  event.preventDefault();
                  submitReply();
                }
                if (event.key === "Escape") setReplyOpen(false);
              }}
              readOnly={posting}
              maxLength={4000}
              autoFocus
              aria-label="Reply to thread as Human PM"
              placeholder="Reply in thread as Human PM…"
              className={cn(INPUT_BASE, "h-16 resize-none py-1.5 leading-5")}
            />
            <div className="flex min-w-0 items-center justify-between gap-2">
              <span className="truncate text-[10.5px] text-zinc-600">
                <span className="desk-num">⌘/Ctrl + Enter</span> to send
              </span>
              <Button
                variant="outline"
                size="sm"
                icon={Send}
                loading={posting}
                disabled={replyText.trim().length === 0}
                onClick={submitReply}
              >
                Reply as Human PM
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </article>
  );
}

function ThreadSkeleton() {
  return (
    <div className={cn(SURFACE_CARD, "p-2.5")}>
      <div className="flex gap-2.5">
        <Skeleton className="h-7 w-7 shrink-0 rounded-md" />
        <div className="min-w-0 flex-1 space-y-2">
          <Skeleton className="h-3 w-48" />
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-4/5" />
        </div>
      </div>
    </div>
  );
}

/* ───────────────────────────── board pane ───────────────────────────── */

export function DeliberationBoardPane({
  channels,
  messages,
  tickets,
  signals,
  loaded,
  storageMode,
  error,
  activeChannel,
  onChannelChange,
  unread,
  focus,
  deliberating,
  busy,
  onPostMessage,
  onTransition,
  onOpenAudit,
  onQueryMemory,
  onOpenDrop,
}: DeliberationBoardPaneProps) {
  const [flashThreadId, setFlashThreadId] = useState<string | null>(null);
  const [flashTicketId, setFlashTicketId] = useState<string | null>(null);
  const [showAllTickets, setShowAllTickets] = useState(false);
  const [draft, setDraft] = useState("");

  const feedAnchorRef = useRef<HTMLDivElement | null>(null);
  const timersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);

  const clearTimers = useCallback(() => {
    for (const timer of timersRef.current) clearTimeout(timer);
    timersRef.current = [];
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  /**
   * Flash + scroll to a thread and/or ticket. The lookup is retried once so a
   * channel switch (or a poll that is about to deliver the message) can land first.
   */
  const reveal = useCallback(
    (target: { threadId?: string | null; ticketId?: string | null; fallbackToFeed?: boolean }) => {
      clearTimers();
      setFlashThreadId(target.threadId ?? null);
      setFlashTicketId(target.ticketId ?? null);

      // Prefer the ticket when both are given: its approval gate is the next human action,
      // and the deliberation thread sits directly underneath it.
      const locate = (): { element: HTMLElement; block: ScrollLogicalPosition } | null => {
        if (typeof document === "undefined") return null;
        const ticket = target.ticketId ? document.getElementById(`ticket-${target.ticketId}`) : null;
        if (ticket) return { element: ticket, block: "start" };
        const thread = target.threadId ? document.getElementById(`thread-${target.threadId}`) : null;
        return thread ? { element: thread, block: "nearest" } : null;
      };

      timersRef.current.push(
        setTimeout(() => {
          const found = locate();
          if (found) {
            found.element.scrollIntoView({ block: found.block, behavior: "smooth" });
            return;
          }
          timersRef.current.push(
            setTimeout(() => {
              const retry = locate();
              if (retry) retry.element.scrollIntoView({ block: retry.block, behavior: "smooth" });
              else if (target.fallbackToFeed) feedAnchorRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
            }, 600)
          );
        }, 140)
      );
      timersRef.current.push(
        setTimeout(() => {
          setFlashThreadId(null);
          setFlashTicketId(null);
        }, FLASH_MS)
      );
    },
    [clearTimers]
  );

  // Cross-pane focus requests from the workbench (deliberation finished, signal → ticket jump).
  const focusNonce = focus?.nonce;
  const focusThreadId = focus?.threadRootId;
  const focusTicketId = focus?.ticketId;
  useEffect(() => {
    if (focusNonce === undefined) return;
    if (!focusThreadId && !focusTicketId) return;
    reveal({ threadId: focusThreadId, ticketId: focusTicketId });
  }, [focusNonce, focusThreadId, focusTicketId, reveal]);

  const channelCounts = useMemo(() => {
    const counts: Record<BoardChannelSlug, number> = { "desk-equities": 0, "risk-compliance": 0, executions: 0 };
    for (const message of messages) {
      if (message.channelSlug in counts) counts[message.channelSlug] += 1;
    }
    return counts;
  }, [messages]);

  const threads = useMemo(() => buildThreads(messages, activeChannel), [messages, activeChannel]);

  const signalById = useMemo(() => {
    const map = new Map<string, AlphaSignalDocument>();
    for (const signal of signals) map.set(signal.signalId, signal);
    return map;
  }, [signals]);

  const sortedTickets = useMemo(
    () =>
      [...tickets].sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt)),
    [tickets]
  );

  const statusLegend = useMemo(() => {
    const counts = new Map<FinancialEventType, number>();
    for (const ticket of tickets) counts.set(ticket.status, (counts.get(ticket.status) ?? 0) + 1);
    return STATUS_LEGEND_ORDER.filter((status) => (counts.get(status) ?? 0) > 0).map((status) => ({
      status,
      count: counts.get(status) ?? 0,
    }));
  }, [tickets]);

  // A focused ticket behind the "older tickets" fold unfolds the strip (and it stays unfolded).
  const flashedIndex = flashTicketId ? sortedTickets.findIndex((ticket) => ticket.ticketId === flashTicketId) : -1;
  useEffect(() => {
    if (flashedIndex >= VISIBLE_TICKET_COUNT) setShowAllTickets(true);
  }, [flashedIndex]);
  const visibleTickets =
    showAllTickets || flashedIndex >= VISIBLE_TICKET_COUNT ? sortedTickets : sortedTickets.slice(0, VISIBLE_TICKET_COUNT);
  const hiddenTicketCount = sortedTickets.length - visibleTickets.length;

  const activeDescription =
    channels.find((channel) => channel.slug === activeChannel)?.description ||
    CHANNEL_FALLBACK_DESCRIPTION[activeChannel];

  const handleJumpToThread = useCallback(
    (ticket: TradeTicketDocument) => {
      if (!ticket.threadRootMessageId) return;
      if (ticket.channelSlug !== activeChannel) onChannelChange(ticket.channelSlug);
      reveal({ threadId: ticket.threadRootMessageId, fallbackToFeed: true });
    },
    [activeChannel, onChannelChange, reveal]
  );

  const handleFocusTicket = useCallback(
    (ticketId: string) => {
      reveal({ ticketId });
    },
    [reveal]
  );

  const posting = busy[busyKey.post(activeChannel)] === true;
  const draftBlank = draft.trim().length === 0;

  const sendDraft = () => {
    const text = draft.trim();
    if (text.length === 0 || posting) return;
    void onPostMessage(activeChannel, text, null)
      .then((result) => {
        if (!result) return;
        setDraft("");
        // New threads are newest-first: bring the top of the feed (and the new thread) into view.
        reveal({ threadId: result.messageId, fallbackToFeed: true });
      })
      .catch(() => null);
  };

  const draftRows = Math.min(3, Math.max(1, draft.split("\n").length));

  return (
    <section aria-label="Deliberation Board" className="flex h-full min-h-0 min-w-0 flex-col bg-[#0d1117]">
      {/* ── Header ── */}
      <header className="shrink-0 border-b border-zinc-800/80">
        <div className="px-3 pb-1.5 pt-2.5">
          <SectionHeader
            icon={MessagesSquare}
            tone="cyan"
            title="Deliberation Board"
            subtitle="Humans + Coder-isolated agents · shared channels"
            right={
              <>
                {storageMode === "mongodb_live" ? (
                  <Badge tone="emerald" dot pulse>
                    MongoDB Atlas
                  </Badge>
                ) : storageMode === "memory_fallback" ? (
                  <Badge tone="amber" dot>
                    In-memory
                  </Badge>
                ) : null}
                <Num className="text-[11px] text-zinc-500">{messages.length} msgs</Num>
              </>
            }
          />
        </div>

        <div role="tablist" aria-label="Board channels" className="flex min-w-0 items-end gap-1 px-2">
          {CHANNEL_ORDER.map((slug) => {
            const active = slug === activeChannel;
            const unseen = active ? 0 : (unread[slug] ?? 0);
            return (
              <button
                key={slug}
                type="button"
                role="tab"
                id={`board-tab-${slug}`}
                aria-selected={active}
                aria-controls="board-feed"
                onClick={() => onChannelChange(slug)}
                className={cn(
                  "-mb-px inline-flex h-8 min-w-0 items-center gap-1.5 border-b-2 px-2 text-[12px] transition-colors",
                  active
                    ? "border-emerald-500 text-zinc-50"
                    : "border-transparent text-zinc-500 hover:border-zinc-700 hover:text-zinc-200"
                )}
              >
                <span className={cn("desk-num truncate", active ? "font-semibold" : "font-medium")}>
                  {CHANNEL_LABEL[slug]}
                </span>
                <span
                  className={cn(
                    "desk-num inline-flex h-4 min-w-[16px] shrink-0 items-center justify-center rounded-[3px] px-1 text-[10px]",
                    active ? "bg-zinc-800 text-zinc-200" : "bg-zinc-800/60 text-zinc-500"
                  )}
                  title={`${channelCounts[slug]} messages`}
                >
                  {channelCounts[slug]}
                </span>
                {unseen > 0 ? (
                  <span
                    className="desk-num inline-flex h-4 min-w-[16px] shrink-0 items-center justify-center gap-1 rounded-full border border-cyan-500/40 bg-cyan-500/15 px-1.5 text-[10px] font-semibold text-cyan-200"
                    title={`${unseen} unread`}
                  >
                    <StatusDot tone="cyan" pulse />
                    {unseen}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        <div className="truncate border-t border-zinc-800/80 px-3 py-1 text-[11px] text-zinc-500" title={activeDescription}>
          {activeDescription}
        </div>
      </header>

      {/* ── Body (independent scroll) ── */}
      <div
        id="board-feed"
        role="tabpanel"
        aria-labelledby={`board-tab-${activeChannel}`}
        className="min-h-0 min-w-0 flex-1 space-y-3 overflow-y-auto overflow-x-hidden p-3"
      >
        {error ? <InlineError message={error} /> : null}

        {/* Trade tickets — every ticket, regardless of channel, so the approval gate is always reachable */}
        <div className="min-w-0 space-y-2">
          <div className="flex min-w-0 items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <span className="desk-label shrink-0 text-zinc-400">Trade Tickets</span>
              <Num className="text-[10.5px] text-zinc-500">{tickets.length}</Num>
            </div>
            {statusLegend.length > 0 ? (
              <div className="flex min-w-0 items-center gap-2.5 overflow-hidden">
                {statusLegend.map(({ status, count }) => (
                  <span key={status} className="inline-flex shrink-0 items-center gap-1 text-[10px] text-zinc-500">
                    <StatusDot tone={LIFECYCLE_TONE[status]} />
                    <Num className="text-zinc-300">{count}</Num>
                    <span className="uppercase tracking-[0.06em]">{EVENT_TYPE_LABEL[status]}</span>
                  </span>
                ))}
              </div>
            ) : (
              <span className="inline-flex shrink-0 items-center gap-1 text-[10px] uppercase tracking-[0.06em] text-zinc-600">
                <ShieldCheck aria-hidden className="h-3 w-3" />
                Human-gated execution
              </span>
            )}
          </div>

          {sortedTickets.length === 0 ? (
            loaded ? (
              <EmptyState
                icon={ClipboardList}
                title="No trade tickets yet"
                hint="Send an Alpha Signal to the desk agents — they propose a ticket, you approve it."
                className="!py-3.5"
              />
            ) : (
              <Skeleton className="h-10 w-full rounded-md" />
            )
          ) : (
            <>
              {visibleTickets.map((ticket, index) => {
                // A ticket awaiting the Human PM stays open in every channel so the gate is
                // always one click away. Settled tickets fold to a summary row outside their
                // own channel, which keeps that channel's threads above the fold.
                const home = ticket.channelSlug === activeChannel;
                return (
                  <TradeTicketCard
                    key={`${ticket.ticketId}:${home ? "home" : "away"}`}
                    ticket={ticket}
                    busy={busy}
                    highlighted={flashTicketId === ticket.ticketId}
                    defaultExpanded={ticket.status === "DELIBERATED" || (home && index === 0)}
                    onTransition={onTransition}
                    onOpenAudit={onOpenAudit}
                    onJumpToThread={handleJumpToThread}
                  />
                );
              })}
              {hiddenTicketCount > 0 ? (
                <Button variant="ghost" size="xs" className="w-full" onClick={() => setShowAllTickets(true)}>
                  Show {hiddenTicketCount} older {hiddenTicketCount === 1 ? "ticket" : "tickets"}
                </Button>
              ) : showAllTickets && sortedTickets.length > VISIBLE_TICKET_COUNT ? (
                <Button variant="ghost" size="xs" className="w-full" onClick={() => setShowAllTickets(false)}>
                  Show fewer tickets
                </Button>
              ) : null}
            </>
          )}
        </div>

        {/* Live deliberation indicator */}
        {deliberating ? (
          <div
            role="status"
            className="desk-animate-fade-in min-w-0 overflow-hidden rounded-md border border-cyan-500/30 bg-cyan-500/[0.06]"
          >
            <div className="flex min-w-0 items-center gap-2 px-2.5 py-2">
              <Spinner className="text-cyan-300" />
              <span className="min-w-0 break-words text-[12px] font-medium leading-[18px] text-cyan-100">
                Equity Analyst + Risk Officer agents deliberating inside isolated Coder workspaces…
              </span>
            </div>
            <ProgressRail tone="cyan" />
          </div>
        ) : null}

        {/* Threaded feed for the active channel */}
        <div ref={feedAnchorRef} className="min-w-0 scroll-mt-3 space-y-2">
          <div className="flex min-w-0 items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <span className="desk-label shrink-0 text-zinc-400">Threads</span>
              <Num className="truncate text-[10.5px] text-zinc-500">
                {CHANNEL_LABEL[activeChannel]} · {threads.length}
              </Num>
            </div>
            <span className="shrink-0 text-[10px] uppercase tracking-[0.06em] text-zinc-600">Newest first</span>
          </div>

          {!loaded ? (
            <>
              <ThreadSkeleton />
              <ThreadSkeleton />
            </>
          ) : threads.length === 0 ? (
            <EmptyState
              icon={MessagesSquare}
              title={`No threads in ${CHANNEL_LABEL[activeChannel]} yet`}
              hint="Agent deliberations and Human PM notes appear here."
            />
          ) : (
            threads.map((thread) => (
              <ThreadCard
                key={thread.root.messageId}
                thread={thread}
                channel={activeChannel}
                flash={flashThreadId === thread.root.messageId}
                busy={busy}
                signalById={signalById}
                onPostMessage={onPostMessage}
                onQueryMemory={onQueryMemory}
                onOpenDrop={onOpenDrop}
                onFocusTicket={handleFocusTicket}
              />
            ))
          )}
        </div>
      </div>

      {/* ── Composer ── */}
      <footer className="shrink-0 border-t border-zinc-800/80 bg-[#0b0f14] p-2.5">
        <div className="flex min-w-0 items-end gap-2">
          <div className="flex shrink-0 items-center gap-1.5 pb-[5px]">
            <ActorAvatar actor={DEFAULT_HUMAN_PM} size="sm" />
            <HumanPmBadge />
          </div>
          <textarea
            value={draft}
            rows={draftRows}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
              event.preventDefault();
              sendDraft();
            }}
            readOnly={posting}
            maxLength={4000}
            aria-label={`Message ${CHANNEL_LABEL[activeChannel]} as Human PM`}
            placeholder={`Message ${CHANNEL_LABEL[activeChannel]} as Human PM…`}
            className={cn(INPUT_BASE, "min-h-[32px] min-w-0 flex-1 resize-none py-[5px] leading-5")}
          />
          <Button
            variant="outline"
            size="md"
            icon={Send}
            loading={posting}
            disabled={draftBlank}
            onClick={sendDraft}
            aria-label="Send message as Human PM"
          >
            Send
          </Button>
        </div>
      </footer>
    </section>
  );
}

export default DeliberationBoardPane;
