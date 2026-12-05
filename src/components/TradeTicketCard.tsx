"use client";

import {
  Ban,
  Check,
  ChevronDown,
  ChevronRight,
  CornerDownRight,
  Lock,
  OctagonAlert,
  PencilLine,
  Receipt,
  ScrollText,
  UserCheck,
  X,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import type { ExecutionReceipt, FinancialEventType, TradeTicketDocument } from "@/lib/contracts";
import {
  EM_DASH,
  EVENT_TYPE_LABEL,
  adapterLabel,
  fmtPrice,
  fmtQty,
  fmtTime,
  fmtUsd,
  shortId,
} from "@/components/desk/format";
import { busyKey, type TradeTicketCardProps } from "@/components/desk/types";
import {
  Badge,
  Button,
  CopyButton,
  Field,
  HashText,
  INPUT_BASE,
  LIFECYCLE_TONE,
  LifecycleBadge,
  Num,
  PolicyCheckBadge,
  SURFACE_CARD,
  SURFACE_INSET,
  TONE_DOT,
  Tooltip,
  cn,
  type Tone,
} from "@/components/desk/ui";

const DEFAULT_APPROVE_RATIONALE =
  "Human PM approval: sizing, limit and stop-loss reviewed against Policy §3.2; cleared for execution.";
const DEFAULT_REJECT_RATIONALE = "Human PM rejected: outside current risk appetite.";

/* ───────────────────────────── lifecycle stepper ───────────────────────────── */

type StepState = "done" | "current" | "future" | "failed";

interface StepView {
  key: string;
  label: string;
  tone: Tone;
  state: StepState;
  actor?: string;
  /** Halo on the current step while the ticket is still moving. */
  pulse: boolean;
}

const LIFECYCLE_ORDER: readonly FinancialEventType[] = ["PROPOSED", "DELIBERATED", "APPROVED", "EXECUTED"];

function buildSteps(ticket: TradeTicketDocument): StepView[] {
  const actors: Partial<Record<FinancialEventType, string | undefined>> = {
    PROPOSED: ticket.proposedBy?.displayName,
    DELIBERATED: ticket.deliberatedBy?.displayName,
    APPROVED: ticket.approvedBy?.displayName,
    EXECUTED: ticket.executionReceipt ? adapterLabel(ticket.executionReceipt.adapterName) : undefined,
  };

  const done = (type: FinancialEventType): StepView => ({
    key: type,
    label: EVENT_TYPE_LABEL[type],
    tone: LIFECYCLE_TONE[type],
    state: "done",
    actor: actors[type],
    pulse: false,
  });

  if (ticket.status === "REJECTED") {
    const reached = ticket.deliberatedBy ? 2 : 1;
    return [
      ...LIFECYCLE_ORDER.slice(0, reached).map(done),
      {
        key: "REJECTED",
        label: EVENT_TYPE_LABEL.REJECTED,
        tone: "rose",
        state: "failed",
        actor: ticket.approvedBy?.displayName ?? "Human PM gate",
        pulse: false,
      },
    ];
  }

  if (ticket.status === "EXECUTION_FAILED") {
    return [
      ...LIFECYCLE_ORDER.slice(0, 3).map(done),
      {
        key: "EXECUTION_FAILED",
        label: EVENT_TYPE_LABEL.EXECUTION_FAILED,
        tone: "rose",
        state: "failed",
        actor: actors.EXECUTED ?? "Brokerage adapter",
        pulse: false,
      },
    ];
  }

  const currentIndex = Math.max(0, LIFECYCLE_ORDER.indexOf(ticket.status));
  return LIFECYCLE_ORDER.map((type, index) => {
    if (index < currentIndex) return done(type);
    if (index === currentIndex) {
      return { ...done(type), state: "current" as const, pulse: type !== "EXECUTED" };
    }
    return {
      key: type,
      label: EVENT_TYPE_LABEL[type],
      tone: "zinc" as const,
      state: "future" as const,
      actor: type === "APPROVED" ? "Human PM only" : undefined,
      pulse: false,
    };
  });
}

const NODE_FILLED: Record<Tone, string> = {
  emerald: "border-emerald-500/70 bg-emerald-500/20 text-emerald-300",
  amber: "border-amber-500/70 bg-amber-500/20 text-amber-300",
  cyan: "border-cyan-500/70 bg-cyan-500/20 text-cyan-300",
  rose: "border-rose-500/70 bg-rose-500/20 text-rose-300",
  zinc: "border-zinc-600 bg-zinc-800/60 text-zinc-300",
  bright: "border-zinc-400 bg-zinc-100/15 text-zinc-50",
};

const NODE_RING: Record<Tone, string> = {
  emerald: "ring-2 ring-emerald-500/25",
  amber: "ring-2 ring-amber-500/25",
  cyan: "ring-2 ring-cyan-500/25",
  rose: "ring-2 ring-rose-500/25",
  zinc: "ring-2 ring-zinc-500/25",
  bright: "ring-2 ring-zinc-100/25",
};

const LINE_FILLED: Record<Tone, string> = {
  emerald: "bg-emerald-500/55",
  amber: "bg-amber-500/55",
  cyan: "bg-cyan-500/55",
  rose: "bg-rose-500/55",
  zinc: "bg-zinc-700",
  bright: "bg-zinc-400",
};

const STEP_LABEL_TONE: Record<Tone, string> = {
  emerald: "text-emerald-300",
  amber: "text-amber-300",
  cyan: "text-cyan-300",
  rose: "text-rose-300",
  zinc: "text-zinc-600",
  bright: "text-zinc-100",
};

function LifecycleStepper({ ticket }: { ticket: TradeTicketDocument }) {
  const steps = buildSteps(ticket);
  return (
    <ol aria-label="Ticket lifecycle" className="flex min-w-0 items-start">
      {steps.map((step, index) => {
        const next = steps[index + 1];
        const isLast = index === steps.length - 1;
        const reached = step.state !== "future";
        const nextReached = next ? next.state !== "future" : false;
        return (
          <li
            key={step.key}
            aria-current={step.state === "current" ? "step" : undefined}
            className={cn("min-w-0", isLast ? "shrink-0 basis-[22%]" : "flex-1")}
          >
            <div className="flex items-center">
              <span
                className={cn(
                  "relative inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border",
                  reached ? NODE_FILLED[step.tone] : "border-zinc-700/80 bg-[#07090d] text-zinc-600",
                  step.state === "current" || step.state === "failed" ? NODE_RING[step.tone] : ""
                )}
              >
                {step.pulse ? (
                  <span
                    aria-hidden
                    className={cn("desk-animate-ping absolute h-2.5 w-2.5 rounded-full", TONE_DOT[step.tone])}
                  />
                ) : null}
                {step.state === "failed" ? (
                  <X aria-hidden className="relative h-3 w-3" strokeWidth={2.8} />
                ) : reached ? (
                  <Check aria-hidden className="relative h-3 w-3" strokeWidth={2.8} />
                ) : (
                  <span className="desk-num relative text-[9px] font-semibold">{index + 1}</span>
                )}
              </span>
              {isLast ? null : (
                <span
                  aria-hidden
                  className={cn("mx-1.5 h-px flex-1", nextReached && next ? LINE_FILLED[next.tone] : "bg-zinc-800")}
                />
              )}
            </div>
            <div className="mt-1.5 min-w-0 pr-2">
              <div
                className={cn(
                  "truncate text-[10px] font-semibold uppercase leading-[14px] tracking-[0.07em]",
                  reached ? STEP_LABEL_TONE[step.tone] : "text-zinc-600"
                )}
              >
                {step.label}
              </div>
              <div className="truncate text-[10.5px] leading-[14px] text-zinc-500" title={step.actor}>
                {step.actor ?? EM_DASH}
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/* ───────────────────────────── gate banner ───────────────────────────── */

const GATE_BANNER_TONE = {
  amber: "border-amber-500/30 bg-amber-500/[0.07] text-amber-200",
  emerald: "border-emerald-500/30 bg-emerald-500/[0.07] text-emerald-200",
  rose: "border-rose-500/35 bg-rose-500/[0.07] text-rose-200",
} as const;

const GATE_ICON_TONE = {
  amber: "text-amber-400",
  emerald: "text-emerald-400",
  rose: "text-rose-400",
} as const;

function GateBanner({ ticket }: { ticket: TradeTicketDocument }) {
  let tone: keyof typeof GATE_BANNER_TONE = "amber";
  let Icon: LucideIcon = Lock;
  let headline = "Coder Workspace Agents Cannot Execute — Human PM Approval Required (Policy §3.3)";
  let detail: string | null = null;

  switch (ticket.status) {
    case "PROPOSED":
      detail = "Awaiting Risk & Compliance deliberation before the approval gate opens.";
      break;
    case "DELIBERATED":
      detail = "Ticket is deliberated and ready for your decision. Approval triggers the brokerage adapter.";
      break;
    case "APPROVED":
    case "EXECUTED":
      tone = "emerald";
      Icon = UserCheck;
      headline = `Approved by ${ticket.approvedBy?.displayName ?? "Human PM"} — human gate satisfied (Policy §3.3)`;
      detail =
        ticket.status === "APPROVED"
          ? "Brokerage adapter is executing the approved order."
          : "Order executed by the control plane after explicit human approval.";
      break;
    case "REJECTED":
      tone = "rose";
      Icon = Ban;
      headline = "Rejected at the human gate — no order was sent to the brokerage adapter.";
      break;
    case "EXECUTION_FAILED":
      tone = "rose";
      Icon = OctagonAlert;
      headline = "Approved, but the brokerage adapter reported a failure. See the ledger.";
      break;
    default:
      break;
  }

  return (
    <div role="note" className={cn("flex min-w-0 items-start gap-2 rounded border px-2.5 py-2", GATE_BANNER_TONE[tone])}>
      <Icon aria-hidden className={cn("mt-px h-3.5 w-3.5 shrink-0", GATE_ICON_TONE[tone])} strokeWidth={2.2} />
      <div className="min-w-0">
        <div className="break-words text-[12px] font-semibold leading-[18px]">{headline}</div>
        {detail ? <div className="break-words text-[11.5px] leading-4 text-zinc-400">{detail}</div> : null}
      </div>
    </div>
  );
}

/* ───────────────────────────── fill receipt ───────────────────────────── */

const RECEIPT_STATUS_TONE: Record<ExecutionReceipt["status"], Tone> = {
  FILLED: "emerald",
  SUBMITTED: "amber",
  REJECTED: "rose",
};

function FillReceipt({ receipt }: { receipt: ExecutionReceipt }) {
  return (
    <div className="min-w-0 rounded border border-emerald-500/30 bg-emerald-500/[0.05] p-2.5">
      <div className="flex min-w-0 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <Receipt aria-hidden className="h-3.5 w-3.5 shrink-0 text-emerald-400" strokeWidth={2.2} />
          <span className="truncate text-[10px] font-semibold uppercase tracking-[0.09em] text-emerald-300">
            Verified Fill Receipt
          </span>
        </div>
        <Badge tone={RECEIPT_STATUS_TONE[receipt.status] ?? "zinc"} dot>
          {receipt.status}
        </Badge>
      </div>
      <div className="mt-2 grid min-w-0 grid-cols-3 gap-x-4 gap-y-2">
        <div className="min-w-0">
          <Field label="Adapter">{adapterLabel(receipt.adapterName)}</Field>
          <div className="desk-num truncate text-[10.5px] leading-[14px] text-zinc-500">{receipt.adapterName}</div>
        </div>
        <div className="col-span-2 min-w-0">
          <div className="desk-label truncate">External Order ID</div>
          <div className="mt-0.5 flex min-w-0 items-center gap-1">
            <Num className="min-w-0 truncate text-[13px] font-medium leading-5 text-zinc-100" title={receipt.externalOrderId}>
              {receipt.externalOrderId || EM_DASH}
            </Num>
            {receipt.externalOrderId ? (
              <CopyButton text={receipt.externalOrderId} label="Copy external order id" />
            ) : null}
          </div>
        </div>
        <Field label="Filled Qty">
          <Num>{fmtQty(receipt.filledQty)}</Num>
        </Field>
        <Field label="Avg Fill Price">
          <Num>{fmtPrice(receipt.avgFillPrice)}</Num>
        </Field>
        <Field label="Total Notional USD">
          <Num className="font-semibold text-emerald-300">{fmtUsd(receipt.totalNotionalUsd)}</Num>
        </Field>
        <Field label="Executed At">
          <Num title={receipt.executedAt}>{fmtTime(receipt.executedAt)}</Num>
        </Field>
      </div>
    </div>
  );
}

/* ───────────────────────────── ticket card ───────────────────────────── */

export function TradeTicketCard({
  ticket,
  busy,
  highlighted = false,
  defaultExpanded,
  onTransition,
  onOpenAudit,
  onJumpToThread,
}: TradeTicketCardProps) {
  const [expanded, setExpanded] = useState<boolean>(defaultExpanded ?? true);
  const [approveNoteOpen, setApproveNoteOpen] = useState(false);
  const [approveNote, setApproveNote] = useState("");
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectRationale, setRejectRationale] = useState(DEFAULT_REJECT_RATIONALE);

  useEffect(() => {
    if (highlighted) setExpanded(true);
  }, [highlighted]);

  const spec = ticket.orderSpec;
  const receipt = ticket.executionReceipt;
  const status = ticket.status;
  const pending = busy[busyKey.ticket(ticket.ticketId)] === true;
  const isLimit = spec.orderType === "LIMIT";
  const checks = ticket.policyChecks ?? [];
  const failedChecks = checks.filter((check) => !check.passed).length;
  const bodyId = `ticket-body-${ticket.ticketId}`;

  const stopDistancePct =
    typeof spec.limitPrice === "number" &&
    spec.limitPrice > 0 &&
    typeof spec.stopLossPrice === "number" &&
    spec.stopLossPrice > 0
      ? ((spec.limitPrice - spec.stopLossPrice) / spec.limitPrice) * 100
      : null;

  const showFilledNotional = status === "EXECUTED" && Boolean(receipt);
  const canDecide = status === "DELIBERATED" || status === "PROPOSED";
  const canApprove = status === "DELIBERATED";
  const ledgerProminent = status === "EXECUTED" || status === "EXECUTION_FAILED" || status === "REJECTED";

  const approve = () => {
    if (!canApprove || pending) return;
    void onTransition(ticket.ticketId, "APPROVED", approveNote.trim() || DEFAULT_APPROVE_RATIONALE).catch(
      () => null
    );
  };

  const confirmReject = () => {
    if (!canDecide || pending) return;
    void onTransition(ticket.ticketId, "REJECTED", rejectRationale.trim() || DEFAULT_REJECT_RATIONALE)
      .then((result) => {
        if (result) setRejectOpen(false);
      })
      .catch(() => null);
  };

  const approveButton = (
    <Button
      variant="primary"
      size="lg"
      icon={UserCheck}
      loading={pending && !rejectOpen}
      disabled={!canApprove || pending}
      onClick={approve}
      className="min-w-0 flex-1 sm:flex-none"
    >
      Human PM Approve &amp; Execute
    </Button>
  );

  return (
    <article
      id={`ticket-${ticket.ticketId}`}
      aria-label={`Trade ticket ${ticket.ticketId}`}
      className={cn(SURFACE_CARD, "min-w-0 scroll-mt-9", highlighted ? "desk-animate-flash" : "")}
    >
      {/* Summary header — always visible */}
      <div
        className={cn(
          "flex min-w-0 cursor-pointer items-center gap-2 px-2.5 py-2",
          expanded ? "border-b border-zinc-800/80" : ""
        )}
        onClick={() => setExpanded((current) => !current)}
      >
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={bodyId}
          aria-label={expanded ? "Collapse ticket" : "Expand ticket"}
          onClick={(event) => {
            event.stopPropagation();
            setExpanded((current) => !current);
          }}
          className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-zinc-500 transition-colors hover:bg-zinc-800/70 hover:text-zinc-200"
        >
          {expanded ? (
            <ChevronDown aria-hidden className="h-3.5 w-3.5" />
          ) : (
            <ChevronRight aria-hidden className="h-3.5 w-3.5" />
          )}
        </button>

        <LifecycleBadge status={status} pulse={status === "DELIBERATED"} />
        <Badge tone={spec.side === "SELL" ? "rose" : "emerald"}>{spec.side}</Badge>

        <div className="flex min-w-0 flex-1 items-baseline gap-2 overflow-hidden whitespace-nowrap">
          <Num className="shrink-0 text-[15px] font-bold leading-5 text-zinc-50">{ticket.ticker}</Num>
          <Num className="shrink-0 text-[12px] text-zinc-300">{fmtQty(spec.quantity)} sh</Num>
          <Num className="shrink-0 text-[12px] text-zinc-400">
            {isLimit ? `@ ${fmtPrice(spec.limitPrice)}` : "MKT"}
          </Num>
          <Num className="min-w-0 truncate text-[12px] font-medium text-zinc-100">
            {fmtUsd(showFilledNotional && receipt ? receipt.totalNotionalUsd : spec.notionalEstimateUsd)}
          </Num>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <Num className="text-[11px] text-zinc-500" title={ticket.ticketId}>
            {shortId(ticket.ticketId, 14)}
          </Num>
          <CopyButton text={ticket.ticketId} label="Copy ticket id" />
          <Num className="text-[10.5px] text-zinc-500" title={ticket.updatedAt}>
            {fmtTime(ticket.updatedAt)}
          </Num>
        </div>
      </div>

      {expanded ? (
        <div id={bodyId} className="min-w-0 space-y-2.5 p-2.5">
          {/* 1 · Order grid */}
          <div className={cn(SURFACE_INSET, "grid min-w-0 grid-cols-4 gap-x-4 gap-y-2.5 p-2.5")}>
            <Field label="Ticket ID">
              <Num className="text-[12px] text-zinc-300" title={ticket.ticketId}>
                {ticket.ticketId}
              </Num>
            </Field>
            <Field label="Ticker">
              <Num className="font-semibold text-zinc-50">{ticket.ticker}</Num>
            </Field>
            <Field label="Side">
              <span className={cn("font-semibold", spec.side === "SELL" ? "text-rose-400" : "text-emerald-400")}>
                {spec.side}
              </span>
            </Field>
            <Field label="Qty">
              <Num>{fmtQty(spec.quantity)}</Num>
              <span className="ml-1 text-[11px] font-normal text-zinc-500">sh</span>
            </Field>
            <Field label="Order Type">
              <span>{spec.orderType}</span>
              <Num className="ml-1.5 text-[11px] font-normal text-zinc-500">{spec.timeInForce}</Num>
            </Field>
            <Field label="Limit Price">
              <Num>{isLimit ? fmtPrice(spec.limitPrice) : EM_DASH}</Num>
            </Field>
            <Field label="Stop-Loss Price">
              <Num>{fmtPrice(spec.stopLossPrice)}</Num>
              {stopDistancePct !== null ? (
                <Num
                  className="ml-1.5 text-[11px] font-medium text-rose-400"
                  title="Stop-loss distance below the limit price"
                >
                  {stopDistancePct >= 0 ? "−" : "+"}
                  {Math.abs(stopDistancePct).toFixed(1)}%
                </Num>
              ) : null}
            </Field>
            <div className="min-w-0">
              <Field label="Total Notional USD">
                <Num className={cn("font-semibold", showFilledNotional ? "text-emerald-300" : "text-zinc-50")}>
                  {fmtUsd(showFilledNotional && receipt ? receipt.totalNotionalUsd : spec.notionalEstimateUsd)}
                </Num>
              </Field>
              <div className="desk-num truncate text-[10.5px] leading-[14px] text-zinc-500">
                {showFilledNotional ? `filled · est. ${fmtUsd(spec.notionalEstimateUsd)}` : "estimate"}
              </div>
            </div>
          </div>

          {/* 2 · Policy checks */}
          <div className="flex min-w-0 flex-wrap items-center gap-1">
            <span className="desk-label mr-1 shrink-0">Policy Checks</span>
            {checks.length === 0 ? (
              <span className="text-[11.5px] text-zinc-600">No policy checks attached</span>
            ) : (
              checks.map((check, index) => <PolicyCheckBadge key={`${check.ruleId}-${index}`} check={check} />)
            )}
            {failedChecks > 0 ? (
              <Badge tone="amber" mono>
                {failedChecks} NEEDS PM REVIEW
              </Badge>
            ) : null}
          </div>

          {/* 3 · Lifecycle stepper */}
          <div className={cn(SURFACE_INSET, "min-w-0 px-2.5 py-2")}>
            <LifecycleStepper ticket={ticket} />
          </div>

          {/* 4 · Human PM approval gate banner */}
          <GateBanner ticket={ticket} />

          {/* 5 · Gate actions */}
          {canDecide ? (
            <div className="min-w-0 space-y-2">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                {canApprove ? (
                  approveButton
                ) : (
                  <Tooltip side="top" align="start" content="Available once the Risk Officer advances the ticket to DELIBERATED">
                    {approveButton}
                  </Tooltip>
                )}
                <Button
                  variant="danger"
                  size="lg"
                  icon={X}
                  disabled={pending}
                  aria-expanded={rejectOpen}
                  onClick={() => setRejectOpen((current) => !current)}
                >
                  Reject
                </Button>
                {canApprove ? (
                  <Button
                    variant="ghost"
                    size="xs"
                    icon={PencilLine}
                    disabled={pending}
                    aria-expanded={approveNoteOpen}
                    onClick={() => setApproveNoteOpen((current) => !current)}
                  >
                    {approveNoteOpen ? "Hide approval note" : "Add approval note"}
                  </Button>
                ) : null}
                <span className="ml-auto hidden shrink-0 text-[10.5px] text-zinc-500 md:inline">
                  Acting as <span className="font-medium text-zinc-300">Human PM</span> · kind: human · role: pm
                </span>
              </div>

              {approveNoteOpen && canApprove ? (
                <input
                  type="text"
                  value={approveNote}
                  onChange={(event) => setApproveNote(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") approve();
                  }}
                  disabled={pending}
                  maxLength={500}
                  aria-label="Approval note"
                  placeholder={DEFAULT_APPROVE_RATIONALE}
                  className={cn(INPUT_BASE, "h-8")}
                />
              ) : null}

              {rejectOpen ? (
                <div className="flex min-w-0 items-center gap-2 rounded border border-rose-500/30 bg-rose-500/[0.05] p-2">
                  <input
                    type="text"
                    value={rejectRationale}
                    onChange={(event) => setRejectRationale(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") confirmReject();
                      if (event.key === "Escape") setRejectOpen(false);
                    }}
                    disabled={pending}
                    maxLength={500}
                    aria-label="Rejection rationale"
                    placeholder={DEFAULT_REJECT_RATIONALE}
                    className={cn(INPUT_BASE, "h-8 min-w-0 flex-1")}
                  />
                  <Button variant="danger" size="md" icon={Ban} loading={pending} onClick={confirmReject}>
                    Confirm Reject
                  </Button>
                  <Button variant="ghost" size="md" disabled={pending} onClick={() => setRejectOpen(false)}>
                    Cancel
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* 6 · Verified fill receipt */}
          {receipt ? <FillReceipt receipt={receipt} /> : null}

          {/* 7 · Footer */}
          <div className="min-w-0 border-t border-zinc-800/80 pt-2">
            {ticket.rationale ? (
              <p className="line-clamp-2 break-words text-[12px] leading-[18px] text-zinc-400" title={ticket.rationale}>
                {ticket.rationale}
              </p>
            ) : null}
            <div className={cn("flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5", ticket.rationale ? "mt-1.5" : "")}>
              <Num className="shrink-0 text-[11px] text-zinc-400">
                {ticket.eventCount} {ticket.eventCount === 1 ? "event" : "events"}
              </Num>
              {ticket.latestEventHash ? (
                <span className="inline-flex min-w-0 items-center gap-1">
                  <span className="desk-label shrink-0">SHA-256</span>
                  <HashText value={ticket.latestEventHash} />
                </span>
              ) : null}
              <div className="ml-auto flex shrink-0 items-center gap-1.5">
                {onJumpToThread && ticket.threadRootMessageId ? (
                  <Button variant="ghost" size="xs" icon={CornerDownRight} onClick={() => onJumpToThread(ticket)}>
                    Jump to thread
                  </Button>
                ) : null}
                <Button
                  variant={ledgerProminent ? "cyan" : "outline"}
                  size={ledgerProminent ? "md" : "xs"}
                  icon={ScrollText}
                  onClick={() => onOpenAudit(ticket.ticketId)}
                >
                  Inspect Financial Event Ledger
                </Button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </article>
  );
}

export default TradeTicketCard;
