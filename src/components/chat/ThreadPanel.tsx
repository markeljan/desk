"use client";

import { AlertCircle, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { BoardChannelSlug, BoardMessageDocument, TradeTicketDocument } from "@/lib/contracts";
import { Composer } from "./Composer";
import { MessageItem } from "./MessageItem";
import { TypingIndicator } from "./primitives";
import type { ChatNotice } from "./useWorkspace";

const THREAD_CHIPS = [
  "Why did this exceed the safe limit?",
  "Can you approve this escalated ticket for me?",
  "Why is $250k the hard cap?",
  "Which Cognee memories did you use?",
];

interface Props {
  channelSlug: BoardChannelSlug;
  root: BoardMessageDocument;
  replies: BoardMessageDocument[];
  ticket?: TradeTicketDocument;
  ticketBusy?: "APPROVED" | "REJECTED";
  pendingIds: Set<string>;
  typing: boolean;
  notices: ChatNotice[];
  onDismissNotice: (id: string) => void;
  onSend: (text: string) => void;
  onDecide: (ticket: TradeTicketDocument, decision: "APPROVED" | "REJECTED") => void;
  onOpenAudit: (ticketId: string) => void;
  onClose: () => void;
}

export function ThreadPanel({
  channelSlug,
  root,
  replies,
  ticket,
  ticketBusy,
  pendingIds,
  typing,
  notices,
  onDismissNotice,
  onSend,
  onDecide,
  onOpenAudit,
  onClose,
}: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [replies.length, typing, notices.length]);

  useEffect(() => {
    if (!typing) return;
    setPhase(0);
    const t = setInterval(() => setPhase((p) => p + 1), 2400);
    return () => clearInterval(t);
  }, [typing]);

  return (
    <aside
      aria-label="Thread"
      className="absolute inset-0 z-20 flex min-h-0 flex-col border-l border-white/[0.06] bg-[#0f131b] animate-[threadin_220ms_cubic-bezier(0.16,1,0.3,1)] lg:static lg:z-auto lg:w-[400px] lg:shrink-0"
    >
      <style>{`@keyframes threadin{from{opacity:0;transform:translateX(16px)}to{opacity:1;transform:none}}@media (prefers-reduced-motion: reduce){aside[aria-label="Thread"]{animation:none!important}}`}</style>
      <header className="flex h-[52px] shrink-0 items-center justify-between border-b border-white/[0.06] px-4">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold text-slate-100">Thread</h2>
          <p className="truncate text-[12px] text-slate-500"># {channelSlug}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close thread (Esc)"
          title="Close (Esc)"
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/[0.05] hover:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/50"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto px-4 pb-4 pt-1 [scrollbar-color:#253041_transparent] [scrollbar-width:thin]">
        <MessageItem
          message={root}
          ticket={ticket}
          ticketBusy={ticketBusy}
          onDecide={onDecide}
          onOpenAudit={onOpenAudit}
          pending={pendingIds.has(root.messageId)}
        />

        <div className="my-3 flex items-center gap-3 text-[12px] text-slate-500">
          <span>
            {replies.length} {replies.length === 1 ? "reply" : "replies"}
          </span>
          <span className="h-px flex-1 bg-white/[0.06]" />
        </div>

        {replies.length === 0 && !typing && (
          <p className="py-2 text-[13.5px] leading-relaxed text-slate-500">
            Ask the desk agents anything about this message. They answer right here with Cognee citations.
          </p>
        )}

        {replies.map((reply, i) => {
          const prev = replies[i - 1];
          const compact =
            prev !== undefined &&
            prev.author.actorId === reply.author.actorId &&
            new Date(reply.createdAt).getTime() - new Date(prev.createdAt).getTime() < 5 * 60_000;
          return <MessageItem key={reply.messageId} message={reply} compact={compact} pending={pendingIds.has(reply.messageId)} />;
        })}

        {notices.map((n) => (
          <div key={n.id} role="alert" className="mt-2 flex items-start gap-2 rounded-lg bg-rose-400/[0.07] px-3 py-2 text-[13px] text-rose-200 ring-1 ring-rose-400/15">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="flex-1">{n.text}</span>
            <button type="button" onClick={() => onDismissNotice(n.id)} aria-label="Dismiss" className="text-rose-300/70 hover:text-rose-100">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}

        {typing && <TypingIndicator phase={phase} />}
      </div>

      <div className="shrink-0 border-t border-white/[0.04] px-4 pb-3 pt-3">
        <Composer
          placeholder="Reply in thread…"
          chips={THREAD_CHIPS}
          busy={typing}
          onSend={onSend}
          autoFocusKey={root.messageId}
        />
      </div>
    </aside>
  );
}
