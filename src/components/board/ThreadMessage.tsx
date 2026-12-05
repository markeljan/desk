"use client";

import {
  CheckCheck,
  CircleDashed,
  CircleX,
  ExternalLink,
  Hand,
  Network,
  Database,
  Sparkles,
  Ticket,
  X,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";
import type { AlphaSignalDocument, BoardCitation, BoardMessageDocument, TaskClaim } from "@/lib/contracts";
import { CITATION_TYPE_LABEL, fmtTime, shortId, truncate } from "@/components/desk/format";
import {
  ActorAvatar,
  ActorProofBadge,
  Badge,
  Button,
  Chip,
  CITATION_ICON,
  CITATION_TONE,
  CopyButton,
  Num,
  ROLE_LABEL,
  SURFACE_INSET,
  Tooltip,
  cn,
  type Tone,
} from "@/components/desk/ui";
import { MessageBody } from "./MessageBody";

const CLAIM_VIEW: Record<TaskClaim["status"], { tone: Tone; label: string; icon: LucideIcon }> = {
  open: { tone: "zinc", label: "Task Open", icon: CircleDashed },
  claimed: { tone: "amber", label: "Task Claimed", icon: Hand },
  completed: { tone: "emerald", label: "Task Completed", icon: CheckCheck },
  failed: { tone: "rose", label: "Task Failed", icon: CircleX },
};

/** Task claim lease pill: OPEN / CLAIMED / COMPLETED / FAILED. */
function TaskClaimPill({ claim }: { claim: TaskClaim }) {
  const view = CLAIM_VIEW[claim.status] ?? CLAIM_VIEW.open;
  const hasDetail = Boolean(claim.claimedBy || claim.claimedAt || claim.leaseExpiresAt);
  const badge = (
    <Badge tone={view.tone} icon={view.icon}>
      {view.label}
    </Badge>
  );
  if (!hasDetail) return badge;
  return (
    <Tooltip
      align="start"
      content={
        <span className="block space-y-0.5">
          <span className="block font-semibold text-zinc-100">{view.label}</span>
          {claim.claimedBy ? <span className="block">By {claim.claimedBy.displayName}</span> : null}
          {claim.claimedAt ? (
            <span className="block">
              At <span className="desk-num text-zinc-100">{fmtTime(claim.claimedAt)}</span>
            </span>
          ) : null}
          {claim.leaseExpiresAt ? (
            <span className="block text-zinc-400">
              Lease until <span className="desk-num">{fmtTime(claim.leaseExpiresAt)}</span>
            </span>
          ) : null}
        </span>
      }
    >
      {badge}
    </Tooltip>
  );
}

function isHttpUrl(url: string | undefined): url is string {
  return typeof url === "string" && /^https?:\/\//i.test(url);
}

/** Inline citation detail preview shown beneath the chip row. */
function CitationPreview({
  citation,
  onClose,
  onQueryMemory,
  onOpenDrop,
}: {
  citation: BoardCitation;
  onClose: () => void;
  onQueryMemory: (query: string) => void;
  onOpenDrop: (dropId: string) => void;
}) {
  const Icon = CITATION_ICON[citation.type];
  return (
    <div className={cn(SURFACE_INSET, "desk-animate-fade-in mt-1.5 min-w-0 p-2")}>
      <div className="flex min-w-0 items-center gap-1.5">
        <Badge tone={CITATION_TONE[citation.type]} icon={Icon}>
          {CITATION_TYPE_LABEL[citation.type]}
        </Badge>
        <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-zinc-100" title={citation.label}>
          {citation.label}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close citation preview"
          className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-zinc-500 transition-colors hover:bg-zinc-800/70 hover:text-zinc-200"
        >
          <X aria-hidden className="h-3 w-3" />
        </button>
      </div>

      {citation.refId ? (
        <div className="mt-1 flex min-w-0 items-center gap-1.5">
          <span className="desk-label shrink-0">Ref</span>
          <Num className="min-w-0 truncate text-[11px] text-zinc-400" title={citation.refId}>
            {citation.refId}
          </Num>
          <CopyButton text={citation.refId} label="Copy reference id" />
        </div>
      ) : null}

      <p
        className={cn(
          "mt-1.5 max-h-32 overflow-y-auto whitespace-pre-wrap break-words border-l border-zinc-700/80 pl-2 text-[12px] leading-[18px]",
          citation.excerpt ? "text-zinc-300" : "italic text-zinc-600"
        )}
      >
        {citation.excerpt || "No excerpt provided"}
      </p>

      {isHttpUrl(citation.url) ? (
        <a
          href={citation.url}
          target="_blank"
          rel="noreferrer noopener"
          className="mt-1.5 inline-flex max-w-full items-center gap-1 text-[11px] text-cyan-300 hover:text-cyan-200 hover:underline"
        >
          <ExternalLink aria-hidden className="h-3 w-3 shrink-0" />
          <span className="desk-num truncate">{citation.url}</span>
        </a>
      ) : null}

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <Button variant="cyan" size="xs" icon={Network} onClick={() => onQueryMemory(citation.label)}>
          Query Cognee Graph
        </Button>
        {citation.type === "data_drop" && citation.refId ? (
          <Button variant="outline" size="xs" icon={Database} onClick={() => onOpenDrop(citation.refId)}>
            Open Drop
          </Button>
        ) : null}
      </div>
    </div>
  );
}

export interface ThreadMessageProps {
  message: BoardMessageDocument;
  /** Replies render with a smaller avatar. */
  isReply?: boolean;
  /** Resolves `attachedSignalId` to a ticker/direction label when known. */
  signal?: AlphaSignalDocument;
  onQueryMemory: (query: string) => void;
  onOpenDrop: (dropId: string) => void;
  /** Scroll to + flash the attached trade ticket card. */
  onFocusTicket: (ticketId: string) => void;
}

/** One board message: identity proof, task claim, formatted body, attachments, citations. */
export function ThreadMessage({
  message,
  isReply = false,
  signal,
  onQueryMemory,
  onOpenDrop,
  onFocusTicket,
}: ThreadMessageProps) {
  const [openCitation, setOpenCitation] = useState<number | null>(null);

  const author = message.author;
  const roleLabel = ROLE_LABEL[author.role] ?? "";
  const showRole = roleLabel.length > 0 && !author.displayName.toLowerCase().includes(roleLabel.toLowerCase());
  // The full Coder Verified Workspace badge is wide: give it its own row.
  const proofOnOwnRow = author.kind === "coder_agent" && Boolean(author.coderWorkspace);
  const citations = message.citations ?? [];
  const activeCitation = openCitation !== null ? citations[openCitation] : undefined;
  const hasAttachments = Boolean(message.attachedTicketId || message.attachedSignalId);

  return (
    <div className="flex min-w-0 gap-2.5">
      <ActorAvatar actor={author} size={isReply ? "sm" : "md"} className={isReply ? "mt-0.5" : undefined} />

      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="min-w-0 truncate text-[12.5px] font-semibold leading-5 text-zinc-100">
            {author.displayName}
          </span>
          {showRole ? <span className="shrink-0 text-[11px] text-zinc-500">{roleLabel}</span> : null}
          {proofOnOwnRow ? null : <ActorProofBadge actor={author} />}
          {!proofOnOwnRow && message.claim ? <TaskClaimPill claim={message.claim} /> : null}
          <Num className="ml-auto shrink-0 pl-2 text-[10.5px] text-zinc-500" title={message.createdAt}>
            {fmtTime(message.createdAt)}
          </Num>
        </div>

        {proofOnOwnRow ? (
          <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-1">
            <ActorProofBadge actor={author} />
            {message.claim ? <TaskClaimPill claim={message.claim} /> : null}
          </div>
        ) : null}

        <MessageBody text={message.body} className="mt-1.5" />

        {hasAttachments ? (
          <div className="mt-2 flex min-w-0 flex-wrap items-center gap-1">
            {message.attachedTicketId ? (
              <Chip
                tone="zinc"
                mono
                icon={Ticket}
                title={`Jump to trade ticket ${message.attachedTicketId}`}
                onClick={() => {
                  if (message.attachedTicketId) onFocusTicket(message.attachedTicketId);
                }}
              >
                {shortId(message.attachedTicketId, 18)}
              </Chip>
            ) : null}
            {message.attachedSignalId ? (
              <Badge
                tone="emerald"
                icon={Sparkles}
                mono
                plain
                title={signal ? `${signal.headline}\n${message.attachedSignalId}` : message.attachedSignalId}
              >
                {signal ? `${signal.ticker} ${signal.direction} · ` : ""}
                {shortId(message.attachedSignalId, 16)}
              </Badge>
            ) : null}
          </div>
        ) : null}

        {citations.length > 0 ? (
          <div className="mt-2 min-w-0">
            <div className="flex min-w-0 flex-wrap items-center gap-1">
              <span className="desk-label mr-0.5 shrink-0">Cites</span>
              {citations.map((citation, index) => (
                <Chip
                  key={`${citation.type}-${citation.refId}-${index}`}
                  tone={CITATION_TONE[citation.type]}
                  icon={CITATION_ICON[citation.type]}
                  active={openCitation === index}
                  aria-expanded={openCitation === index}
                  title={citation.label}
                  onClick={() => setOpenCitation((current) => (current === index ? null : index))}
                >
                  {truncate(citation.label, 44)}
                </Chip>
              ))}
            </div>
            {activeCitation ? (
              <CitationPreview
                citation={activeCitation}
                onClose={() => setOpenCitation(null)}
                onQueryMemory={onQueryMemory}
                onOpenDrop={onOpenDrop}
              />
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export default ThreadMessage;
