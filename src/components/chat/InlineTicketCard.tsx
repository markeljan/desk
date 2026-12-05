"use client";

import { Check, Loader2, Receipt, ScrollText, ShieldAlert, UserCheck, X, Zap } from "lucide-react";
import type { FinancialEventType, TradeTicketDocument } from "@/lib/contracts";
import { capLabel, isAutonomousApprover } from "./autonomyApi";
import { useMandate } from "./mandateContext";
import { cx, qty, usd } from "./primitives";

const STEPS: Array<{ key: FinancialEventType; label: string }> = [
  { key: "PROPOSED", label: "Proposed" },
  { key: "DELIBERATED", label: "Deliberated" },
  { key: "APPROVED", label: "Approved" },
  { key: "EXECUTED", label: "Executed" },
];

const RANK: Record<FinancialEventType, number> = {
  PROPOSED: 0,
  DELIBERATED: 1,
  APPROVED: 2,
  EXECUTED: 3,
  REJECTED: 1,
  EXECUTION_FAILED: 2,
};

const STATUS_STYLE: Record<FinancialEventType, string> = {
  PROPOSED: "bg-slate-400/10 text-slate-300 ring-slate-400/20",
  DELIBERATED: "bg-amber-400/10 text-amber-200 ring-amber-400/25",
  APPROVED: "bg-cyan-400/10 text-cyan-200 ring-cyan-400/25",
  EXECUTED: "bg-emerald-400/10 text-emerald-300 ring-emerald-400/25",
  REJECTED: "bg-rose-400/10 text-rose-300 ring-rose-400/25",
  EXECUTION_FAILED: "bg-rose-400/10 text-rose-300 ring-rose-400/25",
};

function friendlyRule(ruleId: string) {
  const id = ruleId.toLowerCase();
  if (id.includes("autonomy") || id.includes("safe") || id.includes("mandate")) {
    if (id.includes("conf") || id.includes("conviction")) return "Conviction ≥ 80%";
    if (id.includes("stop")) return "Stop ≤ 3.5%";
    if (id.includes("order") || id.includes("limit_only") || id.includes("type")) return "LIMIT Only";
    if (id.includes("risk")) return "Risk Cleared";
    return "Safe Limit";
  }
  if (id.includes("3.2") || id.includes("cap") || id.includes("notional")) return "Policy §3.2 Cap";
  if (id.includes("stop")) return "Stop-Loss";
  if (id.includes("3.3") || id.includes("human") || id.includes("gate")) return "Human Gate";
  if (id.includes("3.1")) return "Policy §3.1";
  if (id.includes("3.4")) return "Policy §3.4";
  return ruleId.replace(/_/g, " ");
}

interface Props {
  ticket: TradeTicketDocument;
  busy?: "APPROVED" | "REJECTED";
  onDecide: (ticket: TradeTicketDocument, decision: "APPROVED" | "REJECTED") => void;
  onOpenAudit: (ticketId: string) => void;
}

export function InlineTicketCard({ ticket, busy, onDecide, onOpenAudit }: Props) {
  const o = ticket.orderSpec;
  const price = o.limitPrice ?? (o.quantity > 0 ? o.notionalEstimateUsd / o.quantity : 0);
  const stopPct = o.stopLossPrice && price > 0 ? ((o.stopLossPrice - price) / price) * 100 : null;
  const rank = RANK[ticket.status];
  const halted = ticket.status === "REJECTED" || ticket.status === "EXECUTION_FAILED";
  const receipt = ticket.executionReceipt;
  const awaiting = ticket.status === "DELIBERATED";
  const mandate = useMandate();
  const autonomous = isAutonomousApprover(ticket.approvedBy?.actorId);
  const overCap = o.notionalEstimateUsd > mandate.maxAutoNotionalUsd;
  // Index of the first step NOT reached; for halted tickets that step renders as the halt point.
  const haltAt =
    ticket.status === "REJECTED"
      ? ticket.deliberatedBy
        ? 2
        : 1
      : ticket.status === "EXECUTION_FAILED"
        ? 3
        : rank + 1;

  const checks = ticket.policyChecks.length
    ? ticket.policyChecks.map((c) => ({ label: friendlyRule(c.ruleId), passed: c.passed, detail: c.detail }))
    : [
        { label: "Policy §3.2 Cap", passed: o.notionalEstimateUsd <= 250_000, detail: "Single-name notional ≤ $250k" },
        { label: "Stop-Loss", passed: Boolean(o.stopLossPrice), detail: "Protective stop attached" },
      ];
  // Dedupe labels that collapse to the same friendly name.
  const seenLabels = new Set<string>();
  for (let i = checks.length - 1; i >= 0; i -= 1) {
    if (seenLabels.has(checks[i].label)) checks.splice(i, 1);
    else seenLabels.add(checks[i].label);
  }
  if (autonomous) {
    if (!seenLabels.has("Safe Limit")) {
      checks.push({ label: "Safe Limit", passed: true, detail: `Notional within the PM's ${capLabel(mandate.maxAutoNotionalUsd)} pre-authorized mandate` });
    }
  } else if (!seenLabels.has("Human Gate")) {
    checks.push({ label: "Human Gate", passed: true, detail: "Only a human PM can approve or execute (Policy §3.3)" });
  }

  const band = autonomous
    ? {
        tone: "border-emerald-400/15 bg-emerald-400/[0.06] text-emerald-200",
        icon: <Zap className="h-3.5 w-3.5" strokeWidth={2.4} />,
        text: ticket.status === "EXECUTED" ? "Autonomous Fill · Within Safe Limits" : "Autonomous · Within Safe Limits",
        note: `Pre-authorized ≤ ${capLabel(mandate.maxAutoNotionalUsd)}`,
      }
    : awaiting
      ? {
          tone: "border-amber-300/15 bg-amber-400/[0.06] text-amber-200",
          icon: <ShieldAlert className="h-3.5 w-3.5" />,
          text: overCap ? "Escalated · Exceeds Safe Limit" : "Needs Human PM Approval",
          note: overCap ? `${usd(o.notionalEstimateUsd)} > ${capLabel(mandate.maxAutoNotionalUsd)} auto cap` : "Outside the autonomy mandate",
        }
      : ticket.status === "EXECUTED"
        ? {
            tone: "border-white/[0.06] bg-white/[0.02] text-slate-300",
            icon: <UserCheck className="h-3.5 w-3.5 text-emerald-300" />,
            text: "Executed · Human PM Approved",
            note: overCap ? `Escalated above ${capLabel(mandate.maxAutoNotionalUsd)}` : "",
          }
        : null;

  return (
    <section
      aria-label={`Trade ticket ${o.side} ${o.quantity} ${o.ticker}`}
      className={cx(
        "mt-2.5 max-w-[560px] overflow-hidden rounded-xl border bg-[#151b26] shadow-[0_6px_20px_-12px_rgba(0,0,0,0.7)]",
        awaiting ? "border-amber-300/20" : autonomous ? "border-emerald-400/20" : "border-white/[0.07]"
      )}
    >
      {band && (
        <div className={cx("flex items-center gap-2 border-b px-4 py-1.5 text-[12px]", band.tone)}>
          {band.icon}
          <span className="font-semibold">{band.text}</span>
          {band.note && <span className="ml-auto truncate tabular-nums opacity-70">{band.note}</span>}
        </div>
      )}
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 pb-3 pt-3.5">
        <div className="min-w-0">
          <p className="text-[15px] font-semibold tracking-[-0.01em] text-slate-50">
            <span className={o.side === "BUY" ? "text-emerald-300" : "text-rose-300"}>{o.side}</span>{" "}
            <span className="tabular-nums">{qty(o.quantity)}</span> {o.ticker}
            <span className="font-normal text-slate-400">
              {" "}
              · {o.orderType}
              {o.limitPrice ? <span className="tabular-nums"> {usd(o.limitPrice, 2)}</span> : null}
            </span>
          </p>
          <p className="mt-1 text-[13px] tabular-nums text-slate-400">
            <span className="text-slate-200">{usd(o.notionalEstimateUsd)}</span>
            {o.stopLossPrice ? (
              <>
                {"  ·  "}Stop {usd(o.stopLossPrice, 2)}
                {stopPct !== null && <span className="text-rose-300/80"> ({stopPct.toFixed(1)}%)</span>}
              </>
            ) : null}
          </p>
        </div>
        <span className={cx("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold tracking-wide ring-1", STATUS_STYLE[ticket.status])}>
          {ticket.status.replace("_", " ")}
        </span>
      </div>

      <ol className="flex items-center gap-0 px-4 pb-3" aria-label="Ticket lifecycle">
        {STEPS.map((step, i) => {
          const reached = i < haltAt;
          const isHalt = i === haltAt && halted;
          return (
            <li key={step.key} className="flex min-w-0 flex-1 items-center last:flex-none">
              <span className="flex items-center gap-1.5">
                <span
                  className={cx(
                    "h-2 w-2 shrink-0 rounded-full",
                    isHalt ? "bg-rose-400" : reached ? (i === 3 ? "bg-emerald-400" : "bg-slate-200") : "bg-slate-700"
                  )}
                />
                <span className={cx("whitespace-nowrap text-[11.5px]", reached ? "text-slate-300" : isHalt ? "text-rose-300" : "text-slate-500")}>
                  {isHalt ? (ticket.status === "REJECTED" ? "Rejected" : "Failed") : step.label}
                </span>
              </span>
              {i < STEPS.length - 1 && (
                <span className={cx("mx-2 h-px min-w-3 flex-1", i + 1 < haltAt ? "bg-slate-500" : "bg-slate-800")} />
              )}
            </li>
          );
        })}
      </ol>

      <ul className="flex flex-wrap gap-1.5 px-4 pb-3.5">
        {checks.map((c) => (
          <li
            key={c.label}
            title={c.detail}
            className={cx(
              "inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11.5px] ring-1",
              c.passed ? "bg-emerald-400/[0.07] text-emerald-200/90 ring-emerald-400/15" : "bg-rose-400/[0.08] text-rose-200 ring-rose-400/20"
            )}
          >
            {c.passed ? <Check className="h-3 w-3" strokeWidth={2.5} /> : <X className="h-3 w-3" strokeWidth={2.5} />}
            {c.label}
          </li>
        ))}
      </ul>

      {awaiting && (
        <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.06] bg-white/[0.015] px-4 py-3">
          <button
            type="button"
            disabled={Boolean(busy)}
            onClick={() => onDecide(ticket, "APPROVED")}
            className="inline-flex h-9 items-center gap-2 rounded-lg bg-emerald-500 px-4 text-[13.5px] font-semibold text-emerald-950 shadow-[0_2px_8px_-2px_rgba(16,185,129,0.45)] transition-colors hover:bg-emerald-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#151b26] disabled:cursor-wait disabled:opacity-60"
          >
            {busy === "APPROVED" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" strokeWidth={2.5} />}
            {busy === "APPROVED" ? "Approving & executing…" : "Approve & Execute"}
          </button>
          <button
            type="button"
            disabled={Boolean(busy)}
            onClick={() => onDecide(ticket, "REJECTED")}
            className="inline-flex h-9 items-center rounded-lg px-3 text-[13.5px] font-medium text-slate-400 transition-colors hover:bg-white/[0.05] hover:text-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 disabled:opacity-50"
          >
            {busy === "REJECTED" ? "Rejecting…" : "Reject"}
          </button>
          <span className="ml-auto text-[12px] text-slate-500">{overCap ? "Above your auto cap · you decide" : "Paper execution · you decide"}</span>
        </div>
      )}

      {ticket.status === "EXECUTED" && receipt && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-emerald-400/10 bg-emerald-400/[0.04] px-4 py-3">
          <Receipt className="h-4 w-4 shrink-0 text-emerald-300" />
          <p className="min-w-0 text-[13px] tabular-nums text-emerald-200">
            <span className="font-mono text-[12px] text-emerald-300/80">{receipt.externalOrderId}</span>
            {"  ·  "}
            {qty(receipt.filledQty)} @ {usd(receipt.avgFillPrice, 2)}
            {"  ·  "}
            <span className="font-semibold">{usd(receipt.totalNotionalUsd)}</span>
          </p>
          <button
            type="button"
            onClick={() => onOpenAudit(ticket.ticketId)}
            className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-medium text-emerald-200 ring-1 ring-emerald-400/20 transition-colors hover:bg-emerald-400/10 focus-visible:outline-none focus-visible:ring-emerald-300"
          >
            <ScrollText className="h-3.5 w-3.5" />
            Inspect SHA-256 Audit Ledger
          </button>
        </div>
      )}

      {halted && (
        <div className="flex items-center justify-between gap-3 border-t border-white/[0.06] px-4 py-2.5 text-[12.5px] text-slate-400">
          <span>
            {ticket.status === "REJECTED" ? "Rejected — no order reached the brokerage." : "Approved, but the brokerage adapter reported a failure."}
          </span>
          <button
            type="button"
            onClick={() => onOpenAudit(ticket.ticketId)}
            className="shrink-0 rounded-md px-2 py-1 text-slate-300 hover:bg-white/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
          >
            View ledger
          </button>
        </div>
      )}
    </section>
  );
}
