"use client";

import { BookOpen, FileText, Globe, MessageSquare, Scale, Sparkles } from "lucide-react";
import { useState } from "react";
import type { BoardCitation, BoardMessageDocument, TradeTicketDocument } from "@/lib/contracts";
import { InlineTicketCard } from "./InlineTicketCard";
import { Avatar, CoderVerifiedBadge, MessageBody, cx, persona, timeLabel } from "./primitives";

const CITE_ICON = {
  cognee_memory: BookOpen,
  data_drop: FileText,
  signal: Sparkles,
  you_web: Globe,
  policy_rule: Scale,
} as const;

const CITE_SOURCE: Record<BoardCitation["type"], string> = {
  cognee_memory: "Cognee memory",
  data_drop: "Data drop",
  signal: "Alpha signal",
  you_web: "You.com live wire",
  policy_rule: "Firm policy",
};

function Citations({ citations }: { citations: BoardCitation[] }) {
  const [open, setOpen] = useState<number | null>(null);
  if (citations.length === 0) return null;
  const active = open !== null ? citations[open] : null;
  return (
    <div className="mt-2">
      <div className="flex flex-wrap gap-1.5">
        {citations.map((c, i) => {
          const Icon = CITE_ICON[c.type] ?? FileText;
          const selected = open === i;
          return (
            <button
              key={`${c.refId}-${i}`}
              type="button"
              aria-expanded={selected}
              onClick={() => setOpen(selected ? null : i)}
              className={cx(
                "inline-flex max-w-[260px] items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] ring-1 transition-colors focus-visible:outline-none focus-visible:ring-cyan-300/60",
                selected
                  ? "bg-cyan-400/10 text-cyan-100 ring-cyan-400/30"
                  : "bg-white/[0.03] text-slate-300 ring-white/[0.08] hover:bg-white/[0.06] hover:text-slate-100"
              )}
            >
              <Icon className="h-3 w-3 shrink-0 opacity-70" />
              <span className="truncate">{c.label}</span>
            </button>
          );
        })}
      </div>
      {active && (
        <div className="mt-2 max-w-[560px] rounded-lg border border-white/[0.07] border-l-cyan-400/40 bg-[#151b26] px-3.5 py-2.5 [border-left-width:2px]">
          <p className="text-[11.5px] font-medium text-slate-500">
            {CITE_SOURCE[active.type]} · <span className="font-mono">{active.refId}</span>
          </p>
          <p className="mt-1 text-[13.5px] leading-relaxed text-slate-300">
            {active.excerpt || "No excerpt was stored with this citation."}
          </p>
          {active.url && (
            <a
              href={active.url}
              target="_blank"
              rel="noreferrer"
              className="mt-1.5 inline-block text-[12.5px] text-cyan-300 underline decoration-cyan-300/30 underline-offset-2 hover:decoration-cyan-300"
            >
              Open source
            </a>
          )}
        </div>
      )}
    </div>
  );
}

interface Props {
  message: BoardMessageDocument;
  /** Collapse header when the same author posted moments ago (Slack-style grouping). */
  compact?: boolean;
  pending?: boolean;
  replies?: BoardMessageDocument[];
  ticket?: TradeTicketDocument;
  ticketBusy?: "APPROVED" | "REJECTED";
  onDecide?: (ticket: TradeTicketDocument, decision: "APPROVED" | "REJECTED") => void;
  onOpenAudit?: (ticketId: string) => void;
  onOpenThread?: (messageId: string) => void;
  highlighted?: boolean;
}

export function MessageItem({
  message,
  compact,
  pending,
  replies,
  ticket,
  ticketBusy,
  onDecide,
  onOpenAudit,
  onOpenThread,
  highlighted,
}: Props) {
  const p = persona(message.author);
  const replyAuthors = replies
    ? Array.from(new Map(replies.map((r) => [r.author.actorId, r.author])).values()).slice(0, 3)
    : [];
  const lastReply = replies && replies.length > 0 ? replies[replies.length - 1] : null;

  return (
    <article
      className={cx(
        "group relative -mx-3 flex gap-3 rounded-lg px-3 transition-colors hover:bg-white/[0.02]",
        compact ? "py-1" : "pb-1.5 pt-3",
        highlighted && "bg-cyan-400/[0.04]",
        pending && "opacity-60"
      )}
    >
      <div className="w-9 shrink-0">
        {compact ? (
          <span className="invisible block pt-1 text-right text-[10.5px] tabular-nums text-slate-600 group-hover:visible">
            {timeLabel(message.createdAt)}
          </span>
        ) : (
          <Avatar actor={message.author} />
        )}
      </div>

      <div className="min-w-0 flex-1">
        {!compact && (
          <header className="mb-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-[14.5px] font-semibold text-slate-100">{p.name}</span>
            {message.author.kind === "human" && (
              <span className="text-[12px] text-slate-500">Portfolio Manager</span>
            )}
            <CoderVerifiedBadge actor={message.author} />
            <time dateTime={message.createdAt} className="text-[12px] tabular-nums text-slate-500">
              {pending ? "Sending…" : timeLabel(message.createdAt)}
            </time>
          </header>
        )}

        <MessageBody body={message.body} />
        <Citations citations={message.citations} />

        {ticket && onDecide && onOpenAudit && (
          <InlineTicketCard ticket={ticket} busy={ticketBusy} onDecide={onDecide} onOpenAudit={onOpenAudit} />
        )}

        {onOpenThread && replies && replies.length > 0 && (
          <button
            type="button"
            onClick={() => onOpenThread(message.messageId)}
            className="-ml-1.5 mt-1.5 flex items-center gap-2 rounded-md px-1.5 py-1 text-[12.5px] transition-colors hover:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/50"
          >
            <span className="flex -space-x-1">
              {replyAuthors.map((a) => (
                <span key={a.actorId} className="rounded-full ring-2 ring-[#0f131b]">
                  <Avatar actor={a} size="xs" />
                </span>
              ))}
            </span>
            <span className="font-semibold text-cyan-300">
              {replies.length} {replies.length === 1 ? "reply" : "replies"}
            </span>
            {lastReply && (
              <span className="hidden text-slate-500 sm:inline">Last reply {timeLabel(lastReply.createdAt)}</span>
            )}
            <span className="text-slate-400">Open thread →</span>
          </button>
        )}
      </div>

      {onOpenThread && !pending && (
        <div className="absolute -top-3 right-2 hidden rounded-lg border border-white/[0.08] bg-[#151b26] shadow-[0_4px_14px_-6px_rgba(0,0,0,0.7)] group-focus-within:flex group-hover:flex">
          <button
            type="button"
            onClick={() => onOpenThread(message.messageId)}
            className="flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[12px] text-slate-300 hover:bg-white/[0.05] hover:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/50"
          >
            <MessageSquare className="h-3.5 w-3.5" />
            Reply in thread
          </button>
        </div>
      )}
    </article>
  );
}
