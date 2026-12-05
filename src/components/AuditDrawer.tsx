"use client";

import {
  ArrowRight,
  Braces,
  ChevronDown,
  ChevronRight,
  GitBranch,
  Link2,
  Receipt,
  RefreshCw,
  ScrollText,
  ShieldAlert,
  ShieldCheck,
  ShieldQuestion,
  Unlink,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type {
  ChainVerificationResult,
  ExecutionReceipt,
  FinancialEventDocument,
  FinancialEventProvenance,
  OrderSpec,
  StorageMode,
  TradeTicketDocument,
} from "@/lib/contracts";
import { deskApi } from "@/components/desk/api";
import {
  adapterLabel,
  fmtInt,
  fmtPrice,
  fmtQty,
  fmtTime,
  fmtUsd,
  fmtUtc,
  prettyJson,
  shortId,
  truncate,
} from "@/components/desk/format";
import type { AuditDrawerProps } from "@/components/desk/types";
import {
  ActorAvatar,
  ActorProofBadge,
  Badge,
  Button,
  CopyButton,
  EmptyState,
  Field,
  HashText,
  INPUT_BASE,
  InlineError,
  LifecycleBadge,
  Num,
  PolicyCheckBadge,
  ProgressRail,
  SURFACE_CARD,
  SURFACE_INSET,
  Skeleton,
  cn,
  type Tone,
} from "@/components/desk/ui";

/* ───────────────────────────── helpers ───────────────────────────── */

const GENESIS = "GENESIS";
const RATIONALE_CLAMP = 360;
const SEGMENTED_MAX_TICKETS = 4;

interface TicketGroup {
  ticketId: string;
  events: FinancialEventDocument[];
  ticket: TradeTicketDocument | undefined;
  /** Latest event timestamp in the group, used to order groups (most recent first). */
  latestAt: string;
}

/** Group by ticket, sequence ascending inside each group, most recently active ticket first. */
function groupEvents(events: FinancialEventDocument[], tickets: TradeTicketDocument[]): TicketGroup[] {
  const byTicket = new Map<string, FinancialEventDocument[]>();
  for (const event of events) {
    const bucket = byTicket.get(event.ticketId);
    if (bucket) bucket.push(event);
    else byTicket.set(event.ticketId, [event]);
  }
  const groups: TicketGroup[] = [];
  for (const [ticketId, bucket] of byTicket) {
    const sorted = [...bucket].sort((a, b) => a.sequence - b.sequence);
    const latestAt = sorted.reduce((latest, event) => (event.timestamp > latest ? event.timestamp : latest), "");
    groups.push({
      ticketId,
      events: sorted,
      ticket: tickets.find((ticket) => ticket.ticketId === ticketId),
      latestAt,
    });
  }
  return groups.sort((a, b) => {
    if (a.latestAt !== b.latestAt) return a.latestAt > b.latestAt ? -1 : 1;
    return a.ticketId < b.ticketId ? -1 : a.ticketId > b.ticketId ? 1 : 0;
  });
}

/**
 * A link is broken when the verifier flagged the event, when a first event does
 * not start from GENESIS, or when it does not point at the hash of the event
 * directly before it. Non-adjacent sequences (a partial view) are not judged.
 */
function isLinkBroken(
  event: FinancialEventDocument,
  previous: FinancialEventDocument | undefined,
  brokenIds: ReadonlySet<string>
): boolean {
  if (brokenIds.has(event.eventId)) return true;
  if (!previous) return event.sequence === 1 && event.prevEventHash !== GENESIS;
  if (previous.sequence + 1 !== event.sequence) return false;
  return event.prevEventHash !== previous.eventHash;
}

const RECEIPT_TONE: Record<ExecutionReceipt["status"], Tone> = {
  FILLED: "emerald",
  SUBMITTED: "amber",
  REJECTED: "rose",
};

/* ───────────────────────────── event card parts ───────────────────────────── */

function Sep() {
  return (
    <span aria-hidden className="text-zinc-700">
      ·
    </span>
  );
}

function OrderStrip({ spec }: { spec: OrderSpec }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] leading-5 text-zinc-400">
      <span className={cn("desk-num font-semibold", spec.side === "SELL" ? "text-rose-400" : "text-emerald-400")}>
        {spec.side}
      </span>
      <Num className="text-zinc-100">{fmtQty(spec.quantity)}</Num>
      <Num className="font-semibold text-zinc-50">{spec.ticker}</Num>
      <Sep />
      <span className="font-medium text-zinc-300">{spec.orderType}</span>
      {spec.limitPrice !== undefined ? <Num className="text-zinc-100">{fmtPrice(spec.limitPrice)}</Num> : null}
      {spec.stopLossPrice !== undefined ? (
        <>
          <Sep />
          <span>stop</span>
          <Num className="text-amber-300">{fmtPrice(spec.stopLossPrice)}</Num>
        </>
      ) : null}
      <Sep />
      <span>notional</span>
      <Num className="text-zinc-100">{fmtUsd(spec.notionalEstimateUsd)}</Num>
      <Sep />
      <Num className="text-zinc-300">{spec.timeInForce}</Num>
    </div>
  );
}

function ReceiptBlock({ receipt }: { receipt: ExecutionReceipt }) {
  return (
    <div className="rounded border border-emerald-500/30 bg-emerald-500/[0.05] p-2.5">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-emerald-300">
          <Receipt aria-hidden className="h-3.5 w-3.5" strokeWidth={2.2} />
          Execution Receipt
        </span>
        <Badge tone={RECEIPT_TONE[receipt.status] ?? "zinc"} dot>
          {receipt.status}
        </Badge>
      </div>
      <div className="grid grid-cols-3 gap-x-4 gap-y-2">
        <Field label="Adapter">{adapterLabel(receipt.adapterName)}</Field>
        <Field label="Status">
          <span className={cn("desk-num", receipt.status === "REJECTED" ? "text-rose-300" : receipt.status === "SUBMITTED" ? "text-amber-300" : "text-emerald-300")}>
            {receipt.status}
          </span>
        </Field>
        <Field label="Executed At">
          <Num className="text-[12px]">{fmtUtc(receipt.executedAt)}</Num>
        </Field>
        <Field label="Filled Qty">
          <Num>{fmtQty(receipt.filledQty)}</Num>
        </Field>
        <Field label="Avg Fill Price">
          <Num>{fmtPrice(receipt.avgFillPrice)}</Num>
        </Field>
        <Field label="Total Notional USD">
          <Num>{fmtUsd(receipt.totalNotionalUsd)}</Num>
        </Field>
        <div className="col-span-3 min-w-0">
          <div className="desk-label">External Order ID</div>
          <div className="mt-0.5 flex min-w-0 items-center gap-1">
            <Num className="min-w-0 truncate text-[12px] font-medium text-zinc-100" title={receipt.externalOrderId}>
              {receipt.externalOrderId || "—"}
            </Num>
            {receipt.externalOrderId ? (
              <CopyButton text={receipt.externalOrderId} label="Copy external order ID" />
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

function MonoChips({ values }: { values: string[] }) {
  return (
    <span className="flex min-w-0 flex-wrap gap-1">
      {values.map((value, index) => (
        <span
          key={`${value}-${index}`}
          title={value}
          className="desk-num inline-flex h-[18px] max-w-full items-center rounded-[4px] border border-zinc-700/80 bg-zinc-800/40 px-1.5 text-[10.5px] text-zinc-300"
        >
          <span className="truncate">{value}</span>
        </span>
      ))}
    </span>
  );
}

function ProvenanceBlock({ provenance }: { provenance: FinancialEventProvenance }) {
  const rows: Array<{ label: string; node: React.ReactNode }> = [];
  if (provenance.signalId) rows.push({ label: "Signal", node: <MonoChips values={[provenance.signalId]} /> });
  if (provenance.sourceDropIds.length > 0) {
    rows.push({ label: "Source Drops", node: <MonoChips values={provenance.sourceDropIds} /> });
  }
  if (provenance.boardMessageIds.length > 0) {
    rows.push({ label: "Board Messages", node: <MonoChips values={provenance.boardMessageIds} /> });
  }
  if (provenance.cogneeQuery) {
    rows.push({
      label: "Cognee Query",
      node: <span className="break-words text-[11.5px] italic leading-4 text-cyan-200/90">{provenance.cogneeQuery}</span>,
    });
  }
  if (provenance.cogneeCitations.length > 0) {
    rows.push({
      label: "Cognee Citations",
      node: (
        <ul className="min-w-0 space-y-0.5">
          {provenance.cogneeCitations.map((citation, index) => (
            <li key={`${index}-${citation.slice(0, 24)}`} title={citation} className="truncate text-[11.5px] leading-4 text-zinc-300">
              {citation}
            </li>
          ))}
        </ul>
      ),
    });
  }

  if (rows.length === 0) {
    return <div className="text-[11.5px] text-zinc-500">No provenance recorded on this event.</div>;
  }

  return (
    <dl className={cn(SURFACE_INSET, "grid grid-cols-[112px_minmax(0,1fr)] gap-x-3 gap-y-1.5 px-2.5 py-2")}>
      {rows.map((row) => (
        <div key={row.label} className="contents">
          <dt className="desk-label pt-0.5">{row.label}</dt>
          <dd className="min-w-0">{row.node}</dd>
        </div>
      ))}
    </dl>
  );
}

function provenanceCount(provenance: FinancialEventProvenance): number {
  return (
    (provenance.signalId ? 1 : 0) +
    provenance.sourceDropIds.length +
    provenance.boardMessageIds.length +
    (provenance.cogneeQuery ? 1 : 0) +
    provenance.cogneeCitations.length
  );
}

function EventCard({ event, broken, chained }: { event: FinancialEventDocument; broken: boolean; chained: boolean }) {
  const [showRaw, setShowRaw] = useState(false);
  const [showProvenance, setShowProvenance] = useState(false);
  const [showFullRationale, setShowFullRationale] = useState(false);

  const rationale = event.rationale;
  const longRationale = rationale.length > RATIONALE_CLAMP;
  const isGenesis = event.prevEventHash === GENESIS;
  const refs = provenanceCount(event.provenance);

  return (
    <article className={cn(SURFACE_CARD, "min-w-0 space-y-2.5 p-3", broken ? "border-rose-500/45" : "")}>
      {/* 1 · identity line */}
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <Num className="text-[12.5px] font-semibold text-zinc-50">seq #{event.sequence}</Num>
        <LifecycleBadge status={event.eventType} />
        {broken ? (
          <Badge tone="rose" icon={Unlink}>
            Broken Link
          </Badge>
        ) : null}
        <span className="ml-auto flex min-w-0 items-center gap-2">
          <Num className="truncate text-[10.5px] text-zinc-500" title={event.eventId}>
            {shortId(event.eventId, 16)}
          </Num>
          <Num className="shrink-0 text-[11px] text-zinc-400">{fmtUtc(event.timestamp)}</Num>
        </span>
      </div>

      {/* 2 · hash chain link */}
      <div
        className={cn(
          SURFACE_INSET,
          "flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 px-2.5 py-1.5",
          broken ? "border-rose-500/40" : ""
        )}
      >
        {broken ? (
          <Unlink aria-hidden className="h-3.5 w-3.5 shrink-0 text-rose-400" strokeWidth={2.2} />
        ) : (
          <Link2
            aria-hidden
            className={cn("h-3.5 w-3.5 shrink-0", chained || isGenesis ? "text-emerald-400" : "text-zinc-600")}
            strokeWidth={2.2}
          />
        )}
        <span className="desk-label">prev</span>
        {isGenesis ? (
          <Badge tone="cyan" mono>
            GENESIS
          </Badge>
        ) : (
          <HashText value={event.prevEventHash} head={10} tail={8} tone={broken ? "rose" : "zinc"} />
        )}
        <ArrowRight aria-hidden className="h-3 w-3 shrink-0 text-zinc-600" />
        <span className="desk-label">hash</span>
        <HashText value={event.eventHash} head={10} tail={8} tone={broken ? "rose" : "emerald"} />
        <span className="ml-auto desk-label hidden sm:inline">SHA-256</span>
      </div>

      {/* 3 · actor + proof */}
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <ActorAvatar actor={event.actor} size="sm" />
        <span className="text-[12.5px] font-medium text-zinc-100">{event.actor.displayName}</span>
        <ActorProofBadge actor={event.actor} />
        <Num className="truncate text-[10.5px] text-zinc-500">{event.actor.actorId}</Num>
      </div>

      {/* 4 · rationale */}
      {rationale ? (
        <div>
          <p className="whitespace-pre-wrap break-words text-[12.5px] leading-5 text-zinc-300">
            {longRationale && !showFullRationale ? truncate(rationale, RATIONALE_CLAMP) : rationale}
          </p>
          {longRationale ? (
            <button
              type="button"
              onClick={() => setShowFullRationale((value) => !value)}
              className="mt-0.5 text-[11px] font-medium text-cyan-400 hover:text-cyan-300"
            >
              {showFullRationale ? "Show less" : "Show more"}
            </button>
          ) : null}
        </div>
      ) : null}

      {/* 5 · order spec */}
      <OrderStrip spec={event.orderSpec} />

      {/* 6 · policy checks */}
      {event.policyChecks.length > 0 ? (
        <div className="flex flex-wrap gap-1">
          {event.policyChecks.map((check, index) => (
            <PolicyCheckBadge key={`${check.ruleId}-${index}`} check={check} />
          ))}
        </div>
      ) : null}

      {/* 7 · execution receipt */}
      {event.executionReceipt ? <ReceiptBlock receipt={event.executionReceipt} /> : null}

      {/* 8 + 9 · provenance / raw JSON / copy */}
      <div className="flex flex-wrap items-center gap-1 border-t border-zinc-800/80 pt-2">
        <Button
          variant="ghost"
          size="xs"
          icon={showProvenance ? ChevronDown : ChevronRight}
          aria-expanded={showProvenance}
          onClick={() => setShowProvenance((value) => !value)}
        >
          <GitBranch aria-hidden className="h-3 w-3" strokeWidth={2.2} />
          Provenance
          <Num className="text-[10px] font-medium text-zinc-500">{fmtInt(refs)}</Num>
        </Button>
        <Button
          variant="ghost"
          size="xs"
          icon={Braces}
          aria-expanded={showRaw}
          onClick={() => setShowRaw((value) => !value)}
        >
          {showRaw ? "Hide Raw JSON" : "Raw JSON"}
        </Button>
        <CopyButton text={event.eventHash} label="Copy eventHash" showLabel className="ml-auto" />
      </div>

      {showProvenance ? <ProvenanceBlock provenance={event.provenance} /> : null}

      {showRaw ? (
        <div className="relative">
          <pre
            className={cn(
              SURFACE_INSET,
              "desk-num max-h-72 overflow-auto whitespace-pre p-2.5 pr-24 text-[11px] leading-[1.5] text-zinc-300"
            )}
          >
            {prettyJson(event)}
          </pre>
          <CopyButton
            text={prettyJson(event)}
            label="Copy JSON"
            showLabel
            className="absolute right-3 top-1.5 border-zinc-700/80 bg-[#151b23]"
          />
        </div>
      ) : null}
    </article>
  );
}

function SkeletonCard() {
  return (
    <div className="relative pb-3 pl-9">
      <Skeleton className="absolute left-0 top-3 h-6 w-6 rounded-full" />
      <div className={cn(SURFACE_CARD, "space-y-2.5 p-3")}>
        <div className="flex items-center gap-2">
          <Skeleton className="h-4 w-14" />
          <Skeleton className="h-4 w-24" />
          <Skeleton className="ml-auto h-4 w-36" />
        </div>
        <Skeleton className="h-7 w-full" />
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="h-4 w-5/6" />
      </div>
    </div>
  );
}

/* ───────────────────────────── integrity banner ───────────────────────────── */

function IntegrityBanner({
  verification,
  loading,
  verifiedAt,
  onReverify,
}: {
  verification: ChainVerificationResult | null;
  loading: boolean;
  verifiedAt: string | null;
  onReverify: () => void;
}) {
  const valid = verification?.valid === true;
  const broken = verification !== null && !verification.valid;

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "flex items-center gap-3 rounded-md border px-3 py-2.5",
        valid
          ? "border-emerald-500/35 bg-emerald-500/[0.07]"
          : broken
            ? "border-rose-500/45 bg-rose-500/[0.08]"
            : "border-zinc-800/80 bg-[#151b23]"
      )}
    >
      {valid ? (
        <ShieldCheck aria-hidden className="h-5 w-5 shrink-0 text-emerald-400" strokeWidth={2} />
      ) : broken ? (
        <ShieldAlert aria-hidden className="h-5 w-5 shrink-0 text-rose-400" strokeWidth={2} />
      ) : (
        <ShieldQuestion aria-hidden className="h-5 w-5 shrink-0 text-zinc-500" strokeWidth={2} />
      )}

      <div className="min-w-0 flex-1">
        {valid && verification ? (
          <div className="text-[13px] font-semibold leading-5 tracking-[0.04em] text-emerald-300">
            CHAIN VERIFIED — <Num>{fmtInt(verification.checkedCount)}</Num>{" "}
            {verification.checkedCount === 1 ? "EVENT" : "EVENTS"}
          </div>
        ) : broken ? (
          <div className="text-[13px] font-semibold leading-5 tracking-[0.04em] text-rose-300">
            TAMPER ALERT — CHAIN BROKEN
          </div>
        ) : (
          <div className="text-[13px] font-semibold leading-5 tracking-[0.04em] text-zinc-300">
            {loading ? "Verifying chain…" : "No verification result"}
          </div>
        )}

        {verification?.detail ? (
          <div className="mt-0.5 line-clamp-2 break-words text-[11.5px] leading-4 text-zinc-400">
            {verification.detail}
          </div>
        ) : !verification && !loading ? (
          <div className="mt-0.5 text-[11.5px] leading-4 text-zinc-500">
            The ledger endpoint did not return a hash-chain verification.
          </div>
        ) : null}

        {broken && verification && verification.brokenEventIds.length > 0 ? (
          <div className="mt-1.5 flex flex-wrap items-center gap-1">
            <span className="desk-label text-rose-300/80">Broken events</span>
            {verification.brokenEventIds.map((id) => (
              <span
                key={id}
                title={id}
                className="desk-num inline-flex h-[18px] items-center rounded-[4px] border border-rose-500/35 bg-rose-500/10 px-1.5 text-[10.5px] text-rose-200"
              >
                {shortId(id, 18)}
              </span>
            ))}
          </div>
        ) : null}
      </div>

      <div className="flex shrink-0 flex-col items-end gap-1">
        <Button variant="outline" size="sm" icon={RefreshCw} loading={loading} onClick={onReverify}>
          Re-Verify Chain
        </Button>
        {verifiedAt ? (
          <span className="text-[10.5px] leading-none text-zinc-500">
            Verified <Num className="text-zinc-400">{fmtTime(verifiedAt)}</Num>
          </span>
        ) : null}
      </div>
    </div>
  );
}

/* ───────────────────────────── ticket filter ───────────────────────────── */

function TicketFilter({
  tickets,
  filterTicketId,
  onChange,
}: {
  tickets: TradeTicketDocument[];
  filterTicketId: string | null;
  onChange: (ticketId: string | null) => void;
}) {
  const known = filterTicketId === null || tickets.some((ticket) => ticket.ticketId === filterTicketId);
  const optionCount = tickets.length + (known ? 0 : 1);

  if (optionCount > SEGMENTED_MAX_TICKETS) {
    return (
      <select
        aria-label="Filter ledger by ticket"
        value={filterTicketId ?? ""}
        onChange={(event) => onChange(event.target.value === "" ? null : event.target.value)}
        className={cn(INPUT_BASE, "desk-num h-7 w-auto min-w-[240px] max-w-[420px] text-[12px]")}
      >
        <option value="">All tickets</option>
        {!known && filterTicketId ? <option value={filterTicketId}>{filterTicketId}</option> : null}
        {tickets.map((ticket) => (
          <option key={ticket.ticketId} value={ticket.ticketId}>
            {ticket.ticketId} · {ticket.ticker} · {ticket.status}
          </option>
        ))}
      </select>
    );
  }

  const optionBase =
    "inline-flex h-7 max-w-full items-center gap-1.5 rounded border px-2 text-[11.5px] font-medium leading-none transition-colors duration-150";
  const optionOn = "border-cyan-500/50 bg-cyan-500/10 text-cyan-100";
  const optionOff = "border-zinc-800/80 bg-[#07090d] text-zinc-400 hover:border-zinc-700 hover:text-zinc-100";

  return (
    <div role="group" aria-label="Filter ledger by ticket" className="flex min-w-0 flex-wrap items-center gap-1.5">
      <button
        type="button"
        aria-pressed={filterTicketId === null}
        onClick={() => onChange(null)}
        className={cn(optionBase, filterTicketId === null ? optionOn : optionOff)}
      >
        All tickets
      </button>
      {!known && filterTicketId ? (
        <button type="button" aria-pressed className={cn(optionBase, optionOn)} title={filterTicketId}>
          <Num>{shortId(filterTicketId, 10)}</Num>
        </button>
      ) : null}
      {tickets.map((ticket) => {
        const active = ticket.ticketId === filterTicketId;
        return (
          <button
            key={ticket.ticketId}
            type="button"
            aria-pressed={active}
            title={ticket.ticketId}
            onClick={() => onChange(ticket.ticketId)}
            className={cn(optionBase, active ? optionOn : optionOff)}
          >
            <Num>{shortId(ticket.ticketId, 10)}</Num>
            <span className="font-semibold text-zinc-100">{ticket.ticker}</span>
            <LifecycleBadge status={ticket.status} />
          </button>
        );
      })}
    </div>
  );
}

/* ───────────────────────────── drawer ───────────────────────────── */

export function AuditDrawer({ open, ticketId, tickets, refreshKey, onClose }: AuditDrawerProps) {
  const safeTickets = Array.isArray(tickets) ? tickets : [];

  const [filterTicketId, setFilterTicketId] = useState<string | null>(ticketId);
  const [events, setEvents] = useState<FinancialEventDocument[]>([]);
  const [verification, setVerification] = useState<ChainVerificationResult | null>(null);
  const [storageMode, setStorageMode] = useState<StorageMode | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadedOnce, setLoadedOnce] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [verifiedAt, setVerifiedAt] = useState<string | null>(null);
  const [reverifyTick, setReverifyTick] = useState(0);

  const requestSeq = useRef(0);
  const closeRef = useRef<HTMLButtonElement | null>(null);

  // Re-seed the filter from the prop whenever the drawer opens or the requested
  // ticket changes. Adjusting state during render (instead of in an effect)
  // means the fetch effect below sees the right filter on its first run.
  const syncKey = `${open ? "open" : "closed"}:${ticketId ?? ""}`;
  const [seenSyncKey, setSeenSyncKey] = useState(syncKey);
  if (seenSyncKey !== syncKey) {
    setSeenSyncKey(syncKey);
    if (open && filterTicketId !== ticketId) setFilterTicketId(ticketId);
  }

  useEffect(() => {
    if (!open) return;
    const seq = ++requestSeq.current;
    setLoading(true);
    deskApi
      .events({ ticketId: filterTicketId, verify: true })
      .then((result) => {
        if (seq !== requestSeq.current) return;
        if (result.ok) {
          setEvents(result.data.events);
          setVerification(result.data.verification ?? null);
          setStorageMode(result.data.storageMode);
          setError(null);
          setVerifiedAt(new Date().toISOString());
        } else {
          setError(result.error);
        }
      })
      .catch((reason: unknown) => {
        if (seq !== requestSeq.current) return;
        setError(reason instanceof Error && reason.message ? reason.message : "Ledger request failed");
      })
      .finally(() => {
        if (seq !== requestSeq.current) return;
        setLoading(false);
        setLoadedOnce(true);
      });
  }, [open, filterTicketId, refreshKey, reverifyTick]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (open) closeRef.current?.focus();
  }, [open]);

  // Filter client-side as well, so the view is consistent the instant the
  // filter changes (and stays correct even if the endpoint ignores `ticketId`).
  const groups = useMemo(() => {
    const scoped = filterTicketId ? events.filter((event) => event.ticketId === filterTicketId) : events;
    return groupEvents(scoped, safeTickets);
  }, [events, filterTicketId, safeTickets]);

  const brokenIds = useMemo(() => new Set(verification?.brokenEventIds ?? []), [verification]);

  if (!open) return null;

  const visibleCount = groups.reduce((total, group) => total + group.events.length, 0);
  const showSkeleton = loading && !loadedOnce;
  const fallbackStore = storageMode === "memory_fallback";

  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <div
        aria-hidden
        onClick={onClose}
        className="desk-animate-fade-in absolute inset-0 bg-black/60 backdrop-blur-[2px]"
      />

      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Immutable Financial Event Ledger"
        className="desk-animate-drawer relative flex h-full w-[720px] max-w-[94vw] flex-col border-l border-zinc-800/80 bg-[#0d1117] shadow-2xl shadow-black/80"
      >
        {/* Header */}
        <div className="shrink-0 space-y-3 border-b border-zinc-800/80 px-4 pb-3 pt-3.5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-2.5">
              <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-zinc-800/80 bg-[#151b23]">
                <ScrollText aria-hidden className="h-3.5 w-3.5 text-emerald-400" strokeWidth={2.2} />
              </span>
              <div className="min-w-0">
                <h2 className="truncate text-[14px] font-semibold leading-5 text-zinc-50">
                  Immutable Financial Event Ledger
                </h2>
                <p className="truncate text-[11.5px] leading-4 text-zinc-500">
                  {fallbackStore ? (
                    <span className="font-medium text-amber-300">In-memory fallback store</span>
                  ) : (
                    <span className="text-zinc-400">MongoDB Atlas</span>
                  )}{" "}
                  · append-only · SHA-256 hash chain
                </p>
              </div>
            </div>
            <button
              ref={closeRef}
              type="button"
              onClick={onClose}
              aria-label="Close audit ledger"
              title="Close (Esc)"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded border border-transparent text-zinc-400 transition-colors hover:border-zinc-700/80 hover:bg-zinc-800/60 hover:text-zinc-100"
            >
              <X aria-hidden className="h-4 w-4" />
            </button>
          </div>

          <IntegrityBanner
            verification={verification}
            loading={loading}
            verifiedAt={verifiedAt}
            onReverify={() => setReverifyTick((tick) => tick + 1)}
          />

          <div className="flex items-start justify-between gap-3">
            <TicketFilter tickets={safeTickets} filterTicketId={filterTicketId} onChange={setFilterTicketId} />
            <span className="shrink-0 pt-1.5 text-[11px] leading-4 text-zinc-500">
              <Num className="font-medium text-zinc-200">{fmtInt(visibleCount)}</Num>{" "}
              {visibleCount === 1 ? "event" : "events"}
            </span>
          </div>
        </div>

        {loading ? <ProgressRail tone="emerald" className="shrink-0" /> : <div aria-hidden className="h-px shrink-0" />}

        {/* Timeline */}
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-4">
          {error ? <InlineError message={`Ledger unavailable: ${error}`} className="mb-3" /> : null}

          {showSkeleton ? (
            <div>
              <SkeletonCard />
              <SkeletonCard />
              <SkeletonCard />
            </div>
          ) : visibleCount === 0 ? (
            <EmptyState
              icon={ScrollText}
              title="No Financial Events yet"
              hint="Send an Alpha Signal to the desk agents to open the first PROPOSED event."
              className="py-10"
            />
          ) : (
            <div className="space-y-4">
              {groups.map((group) => {
                const last = group.events[group.events.length - 1];
                const spec = group.ticket?.orderSpec ?? last.orderSpec;
                const status = group.ticket?.status ?? last.eventType;
                return (
                  <section key={group.ticketId} aria-label={`Ticket ${group.ticketId}`}>
                    <div className="sticky top-0 z-10 -mx-1 mb-2 flex min-w-0 items-center gap-2 border-b border-zinc-800/80 bg-[#0d1117] px-1 pb-1.5 pt-1">
                      <span className="desk-label shrink-0">Ticket</span>
                      <Num className="min-w-0 truncate text-[12px] font-medium text-zinc-100" title={group.ticketId}>
                        {group.ticketId || "—"}
                      </Num>
                      <CopyButton text={group.ticketId} label="Copy ticket ID" />
                      <Num className="shrink-0 text-[12px] font-semibold text-zinc-50">{spec.ticker}</Num>
                      <Num
                        className={cn(
                          "shrink-0 text-[11.5px] font-semibold",
                          spec.side === "SELL" ? "text-rose-400" : "text-emerald-400"
                        )}
                      >
                        {spec.side}
                      </Num>
                      <Num className="shrink-0 text-[11.5px] text-zinc-300">{fmtQty(spec.quantity)}</Num>
                      <span className="ml-auto flex shrink-0 items-center gap-2">
                        <LifecycleBadge status={status} />
                        <Num className="text-[11px] text-zinc-500">
                          {fmtInt(group.events.length)} {group.events.length === 1 ? "event" : "events"}
                        </Num>
                      </span>
                    </div>

                    <ol>
                      {group.events.map((event, index) => {
                        const previous = index > 0 ? group.events[index - 1] : undefined;
                        const next = index < group.events.length - 1 ? group.events[index + 1] : undefined;
                        const broken = isLinkBroken(event, previous, brokenIds);
                        const nextBroken = next ? isLinkBroken(next, event, brokenIds) : false;
                        const chained = previous !== undefined && !broken;
                        return (
                          <li key={event.eventId} className="relative pb-3 pl-9 last:pb-0">
                            {previous ? (
                              <span
                                aria-hidden
                                className={cn(
                                  "absolute left-[11px] top-0 h-3 w-px",
                                  broken ? "bg-rose-500/70" : "bg-emerald-500/40"
                                )}
                              />
                            ) : null}
                            {next ? (
                              <span
                                aria-hidden
                                className={cn(
                                  "absolute bottom-0 left-[11px] top-9 w-px",
                                  nextBroken ? "bg-rose-500/70" : "bg-emerald-500/40"
                                )}
                              />
                            ) : null}
                            <span
                              aria-hidden
                              className={cn(
                                "desk-num absolute left-0 top-3 inline-flex h-6 w-6 items-center justify-center rounded-full border bg-[#07090d] text-[10.5px] font-semibold",
                                broken
                                  ? "border-rose-500/60 text-rose-300"
                                  : "border-emerald-500/45 text-emerald-300"
                              )}
                            >
                              {event.sequence}
                            </span>
                            <EventCard event={event} broken={broken} chained={chained} />
                          </li>
                        );
                      })}
                    </ol>
                  </section>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="shrink-0 border-t border-zinc-800/80 bg-[#0a0d12] px-4 py-2 text-[11px] leading-4 text-zinc-500">
          Events are append-only. Each <span className="desk-num text-zinc-400">eventHash</span> ={" "}
          <span className="desk-num text-zinc-400">SHA-256(prevEventHash + canonical event body)</span>. Only a Human PM
          may emit <span className="desk-num text-emerald-400/90">APPROVED</span>.
        </div>
      </aside>
    </div>
  );
}

export default AuditDrawer;
