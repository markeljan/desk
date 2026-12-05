import { customAlphabet } from "nanoid";
import { z } from "zod";
import {
  OrderSpecSchema,
  ProposeTicketRequestSchema,
  SYSTEM_ACTOR,
  TransitionTicketRequestSchema,
  type ActorIdentity,
  type DeskCollections,
  type ExecutionReceipt,
  type FinancialEventDocument,
  type FinancialEventProvenance,
  type FinancialEventType,
  type OrderSpec,
  type TicketActionResponse,
  type TicketsGetResponse,
  type TradeTicketDocument,
  type EventsGetResponse,
} from "@/lib/contracts";
import { postBoardMessage } from "@/lib/board/service";
import { getBrokerageAdapter } from "@/lib/brokerage";
import { getCollections } from "@/lib/db/mongo";
import { errorMessage, nowIso, stripUndefined, toPlainData } from "@/lib/db/util";
import {
  ConcurrentTransitionError,
  ForbiddenActorError,
  LedgerIntegrityError,
  LedgerValidationError,
  TicketNotFoundError,
} from "./errors";
import { GENESIS_HASH, computeEventHash, verifyEventChain, type FinancialEventHashPayload } from "./hash";
import { assertActorAuthorizedForTransition, assertTransitionAllowed, isHumanPm } from "./state-machine";

const idSuffix = customAlphabet("0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ", 14);
export const newTicketId = () => `tkt_${idSuffix()}`;
export const newEventId = () => `fevt_${idSuffix()}`;

export type ProposeTradeTicketInput = z.input<typeof ProposeTicketRequestSchema>;
export type TransitionTradeTicketInput = z.input<typeof TransitionTicketRequestSchema>;

function parseOrThrow<S extends z.ZodTypeAny>(schema: S, value: unknown, label: string): z.output<S> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new LedgerValidationError(
      `Invalid ${label}: ${parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"} ${i.message}`).join("; ")}`,
      parsed.error.issues
    );
  }
  return parsed.data;
}

function isDuplicateKey(error: unknown): boolean {
  return (error as { code?: unknown })?.code === 11000;
}

function normalizeOrderSpec(spec: OrderSpec): OrderSpec {
  return { ...spec, ticker: spec.ticker.trim().toUpperCase() };
}

function mergeOrderSpec(base: OrderSpec, patch: Partial<OrderSpec> | undefined): OrderSpec {
  if (!patch) return base;
  const defined = stripUndefined(patch) as Partial<OrderSpec>;
  const merged: OrderSpec = { ...base, ...defined };
  // Keep the notional estimate coherent when sizing is changed without a new estimate.
  if (defined.quantity !== undefined && defined.notionalEstimateUsd === undefined && base.quantity > 0) {
    merged.notionalEstimateUsd = Math.round((base.notionalEstimateUsd * defined.quantity * 100) / base.quantity) / 100;
  }
  return normalizeOrderSpec(parseOrThrow(OrderSpecSchema, merged, "orderSpec"));
}

function union(a: string[] = [], b: string[] = []): string[] {
  return [...new Set([...a, ...b])];
}

function mergeProvenance(
  base: FinancialEventProvenance,
  patch: Partial<FinancialEventProvenance> | undefined
): FinancialEventProvenance {
  if (!patch) return base;
  return {
    signalId: patch.signalId ?? base.signalId,
    cogneeQuery: patch.cogneeQuery ?? base.cogneeQuery,
    sourceDropIds: union(base.sourceDropIds, patch.sourceDropIds),
    boardMessageIds: union(base.boardMessageIds, patch.boardMessageIds),
    cogneeCitations: union(base.cogneeCitations, patch.cogneeCitations),
  };
}

/** Builds a sealed (hashed) Financial Event. What is hashed is exactly what is stored. */
export function sealFinancialEvent(payload: FinancialEventHashPayload): FinancialEventDocument {
  const plain = toPlainData(payload);
  return { ...plain, eventHash: computeEventHash(plain) };
}

async function appendEvent(collections: DeskCollections, event: FinancialEventDocument): Promise<void> {
  try {
    await collections.financial_events.insertOne(event);
  } catch (error) {
    if (isDuplicateKey(error)) throw new ConcurrentTransitionError(event.ticketId, event.sequence);
    throw error;
  }
}

async function loadTicketChain(
  collections: DeskCollections,
  ticketId: string
): Promise<{ ticket: TradeTicketDocument; events: FinancialEventDocument[]; latest: FinancialEventDocument }> {
  const ticket = await collections.trade_tickets.findOne({ ticketId });
  if (!ticket) throw new TicketNotFoundError(ticketId);
  const events = await collections.financial_events.find({ ticketId }, { sort: { sequence: 1 } });
  const latest = events[events.length - 1];
  if (!latest) {
    throw new LedgerIntegrityError(ticketId, "ticket has no financial events", []);
  }
  const verification = verifyEventChain(events);
  if (!verification.valid) {
    throw new LedgerIntegrityError(ticketId, verification.detail, verification.brokenEventIds);
  }
  return { ticket, events, latest };
}

function ticketPatchFor(event: FinancialEventDocument): Partial<TradeTicketDocument> {
  const patch: Partial<TradeTicketDocument> = {
    status: event.eventType,
    ticker: event.orderSpec.ticker,
    orderSpec: event.orderSpec,
    policyChecks: event.policyChecks,
    provenance: event.provenance,
    rationale: event.rationale,
    latestEventId: event.eventId,
    latestEventHash: event.eventHash,
    eventCount: event.sequence,
    updatedAt: event.timestamp,
  };
  if (event.eventType === "DELIBERATED") patch.deliberatedBy = event.actor;
  if (event.eventType === "APPROVED") patch.approvedBy = event.actor;
  if (event.executionReceipt) patch.executionReceipt = event.executionReceipt;
  return patch;
}

async function materialize(collections: DeskCollections, event: FinancialEventDocument): Promise<TradeTicketDocument> {
  await collections.trade_tickets.updateOne({ ticketId: event.ticketId }, { $set: ticketPatchFor(event) });
  const ticket = await collections.trade_tickets.findOne({ ticketId: event.ticketId });
  if (!ticket) throw new TicketNotFoundError(event.ticketId);
  return ticket;
}

async function postComplianceBlock(ticketId: string | undefined, error: ForbiddenActorError): Promise<void> {
  try {
    await postBoardMessage({
      channelSlug: "risk-compliance",
      author: SYSTEM_ACTOR,
      body: `🚫 BLOCKED ${error.attemptedEventType}${ticketId ? ` on ${ticketId}` : ""}: ${error.actor.displayName} (${
        error.actor.kind
      }:${error.actor.role}) attempted a human-gated action. Policy HUMAN_GATED_EXECUTION — returned 403 FORBIDDEN_ACTOR. No Financial Event was written.`,
      citations: [],
      attachedTicketId: ticketId,
    });
  } catch (boardError) {
    console.warn(`[desk:compliance] could not post block notice to #risk-compliance: ${errorMessage(boardError)}`);
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** Creates tkt_<id> with a sequence-1 PROPOSED event chained from GENESIS. */
export async function proposeTradeTicket(input: ProposeTradeTicketInput): Promise<TicketActionResponse> {
  const data = parseOrThrow(ProposeTicketRequestSchema, input, "trade ticket proposal");
  assertActorAuthorizedForTransition("PROPOSED", data.actor);
  const collections = await getCollections();

  const ticketId = newTicketId();
  const timestamp = nowIso();
  const orderSpec = normalizeOrderSpec(data.orderSpec);

  const event = sealFinancialEvent({
    eventId: newEventId(),
    ticketId,
    sequence: 1,
    eventType: "PROPOSED",
    actor: data.actor,
    orderSpec,
    rationale: data.rationale,
    policyChecks: data.policyChecks,
    provenance: data.provenance,
    prevEventHash: GENESIS_HASH,
    timestamp,
  });

  // The ledger is the source of truth: append the event first, then materialize the ticket view.
  await appendEvent(collections, event);

  const ticket: TradeTicketDocument = toPlainData({
    ticketId,
    status: "PROPOSED" as FinancialEventType,
    ticker: orderSpec.ticker,
    orderSpec,
    proposedBy: data.actor,
    signalId: data.provenance.signalId,
    channelSlug: data.channelSlug,
    threadRootMessageId: data.threadRootMessageId,
    latestEventId: event.eventId,
    latestEventHash: event.eventHash,
    eventCount: 1,
    policyChecks: data.policyChecks,
    provenance: data.provenance,
    rationale: data.rationale,
    createdAt: timestamp,
    updatedAt: timestamp,
  });
  await collections.trade_tickets.insertOne(ticket);

  return { ticket, event, storageMode: collections.mode };
}

/**
 * Runs the control-plane execution runner for an APPROVED ticket: re-verifies the human PM approval,
 * calls the active brokerage adapter, and appends EXECUTED (or EXECUTION_FAILED) chained onto the
 * APPROVED event's hash. Posts an execution summary to #executions.
 */
async function runExecution(
  collections: DeskCollections,
  approvalEvent: FinancialEventDocument,
  receiptOverride?: ExecutionReceipt,
  forcedType?: "EXECUTED" | "EXECUTION_FAILED",
  rationaleOverride?: string
): Promise<{ executionEvent: FinancialEventDocument; receipt: ExecutionReceipt; ticket: TradeTicketDocument }> {
  if (approvalEvent.eventType !== "APPROVED" || !isHumanPm(approvalEvent.actor)) {
    throw new ForbiddenActorError(
      `FORBIDDEN_ACTOR: execution requires an APPROVED event emitted by a human PM (found ${approvalEvent.eventType} by ${approvalEvent.actor.kind}:${approvalEvent.actor.role})`,
      approvalEvent.actor,
      "EXECUTED"
    );
  }

  const adapter = getBrokerageAdapter();
  let receipt: ExecutionReceipt;
  let eventType: "EXECUTED" | "EXECUTION_FAILED";
  let rationale: string;

  if (receiptOverride) {
    receipt = receiptOverride;
    eventType = forcedType ?? (receipt.status === "REJECTED" ? "EXECUTION_FAILED" : "EXECUTED");
    rationale = rationaleOverride ?? `Execution recorded by control plane (${receipt.adapterName} ${receipt.externalOrderId})`;
  } else if (forcedType === "EXECUTION_FAILED") {
    receipt = failedReceipt(adapter.name, approvalEvent, rationaleOverride ?? "Execution marked failed by control plane");
    eventType = "EXECUTION_FAILED";
    rationale = rationaleOverride ?? "Execution marked failed by control plane";
  } else {
    try {
      receipt = await adapter.executeApprovedOrder({
        ticketId: approvalEvent.ticketId,
        orderSpec: approvalEvent.orderSpec,
        approvedBy: approvalEvent.actor,
        approvalEventId: approvalEvent.eventId,
      });
      eventType = receipt.status === "REJECTED" ? "EXECUTION_FAILED" : "EXECUTED";
      rationale =
        eventType === "EXECUTED"
          ? `${receipt.status} via ${receipt.adapterName}: ${approvalEvent.orderSpec.side} ${receipt.filledQty} ${
              approvalEvent.orderSpec.ticker
            } @ $${receipt.avgFillPrice.toFixed(2)} (order ${receipt.externalOrderId}) after human PM approval ${
              approvalEvent.eventId
            }`
          : `Venue rejected order ${receipt.externalOrderId} via ${receipt.adapterName}`;
    } catch (error) {
      const reason = errorMessage(error);
      receipt = failedReceipt(adapter.name, approvalEvent, reason);
      eventType = "EXECUTION_FAILED";
      rationale = `Brokerage adapter ${adapter.name} failed: ${reason}`;
    }
  }

  assertActorAuthorizedForTransition(eventType, SYSTEM_ACTOR, {
    fromStatus: approvalEvent.eventType,
    latestEvent: approvalEvent,
    ticketId: approvalEvent.ticketId,
  });
  assertTransitionAllowed(approvalEvent.eventType, eventType);

  const executionEvent = sealFinancialEvent({
    eventId: newEventId(),
    ticketId: approvalEvent.ticketId,
    sequence: approvalEvent.sequence + 1,
    eventType,
    actor: SYSTEM_ACTOR,
    orderSpec: approvalEvent.orderSpec,
    rationale,
    policyChecks: approvalEvent.policyChecks,
    provenance: approvalEvent.provenance,
    executionReceipt: receipt,
    prevEventHash: approvalEvent.eventHash,
    timestamp: nowIso(),
  });
  await appendEvent(collections, executionEvent);
  const ticket = await materialize(collections, executionEvent);

  await postExecutionSummary(approvalEvent, executionEvent, receipt);
  return { executionEvent, receipt, ticket };
}

function failedReceipt(
  adapterName: ExecutionReceipt["adapterName"],
  approvalEvent: FinancialEventDocument,
  reason: string
): ExecutionReceipt {
  return {
    adapterName,
    externalOrderId: `NOFILL-${approvalEvent.eventId}`,
    status: "REJECTED",
    filledQty: 0,
    avgFillPrice: 0,
    totalNotionalUsd: 0,
    executedAt: new Date().toISOString(),
    rawAdapterMeta: { error: reason, approvalEventId: approvalEvent.eventId },
  };
}

async function postExecutionSummary(
  approvalEvent: FinancialEventDocument,
  executionEvent: FinancialEventDocument,
  receipt: ExecutionReceipt
): Promise<void> {
  const spec = executionEvent.orderSpec;
  const usd = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const body =
    executionEvent.eventType === "EXECUTED"
      ? `✅ EXECUTED ${executionEvent.ticketId}: ${spec.side} ${receipt.filledQty} ${spec.ticker} @ $${usd(
          receipt.avgFillPrice
        )} — notional $${usd(receipt.totalNotionalUsd)} via ${receipt.adapterName} (order ${receipt.externalOrderId}, ${
          receipt.status
        }). Human approval: ${approvalEvent.actor.displayName} · approval ${approvalEvent.eventId} · execution ${
          executionEvent.eventId
        } · hash ${executionEvent.eventHash.slice(0, 16)}… ⟵ ${executionEvent.prevEventHash.slice(0, 16)}…`
      : `⚠️ EXECUTION_FAILED ${executionEvent.ticketId}: ${spec.side} ${spec.quantity} ${spec.ticker} via ${
          receipt.adapterName
        } — ${executionEvent.rationale}. Approval ${approvalEvent.eventId} · event ${
          executionEvent.eventId
        } · hash ${executionEvent.eventHash.slice(0, 16)}…`;
  try {
    await postBoardMessage({
      channelSlug: "executions",
      author: SYSTEM_ACTOR,
      body,
      citations: [],
      attachedTicketId: executionEvent.ticketId,
      ...(executionEvent.provenance.signalId ? { attachedSignalId: executionEvent.provenance.signalId } : {}),
    });
  } catch (error) {
    console.warn(`[desk:ledger] could not post execution summary to #executions: ${errorMessage(error)}`);
  }
}

/**
 * Appends the next immutable Financial Event for a ticket.
 *  - 403 ForbiddenActorError: actor not allowed (e.g. coder_agent -> APPROVED / EXECUTED)
 *  - 404 TicketNotFoundError
 *  - 409 InvalidTransitionError / ConcurrentTransitionError / LedgerIntegrityError
 * APPROVED (with autoExecuteOnApprove, default true) immediately runs the execution adapter and
 * appends EXECUTED / EXECUTION_FAILED chained onto the APPROVED hash.
 */
export async function transitionTradeTicket(
  ticketId: string,
  input: TransitionTradeTicketInput
): Promise<TicketActionResponse> {
  const data = parseOrThrow(TransitionTicketRequestSchema, input, "transition request");
  if (!ticketId || typeof ticketId !== "string") throw new LedgerValidationError("ticketId is required");

  try {
    // 1. Static guardrail first: never reveal ticket state to a forbidden actor.
    assertActorAuthorizedForTransition(data.eventType, data.actor, { ticketId });

    const collections = await getCollections();
    const { latest } = await loadTicketChain(collections, ticketId);
    const fromStatus = latest.eventType;

    // 2. Context-dependent guardrail (final PM rejection, approval provenance for executions).
    assertActorAuthorizedForTransition(data.eventType, data.actor, { fromStatus, latestEvent: latest, ticketId });

    // 3. State machine.
    assertTransitionAllowed(fromStatus, data.eventType);

    // Control-plane execution runner path (system actor recording / running an execution).
    if (data.eventType === "EXECUTED" || data.eventType === "EXECUTION_FAILED") {
      const { executionEvent, receipt, ticket } = await runExecution(
        collections,
        latest,
        data.executionReceipt,
        data.executionReceipt || data.eventType === "EXECUTION_FAILED" ? data.eventType : undefined,
        data.rationale
      );
      return { ticket, event: executionEvent, executionEvent, receipt, storageMode: collections.mode };
    }

    const event = sealFinancialEvent({
      eventId: newEventId(),
      ticketId,
      sequence: latest.sequence + 1,
      eventType: data.eventType,
      actor: data.actor,
      orderSpec: mergeOrderSpec(latest.orderSpec, data.orderSpec),
      rationale: data.rationale,
      policyChecks: data.policyChecks ?? latest.policyChecks,
      provenance: mergeProvenance(latest.provenance, data.provenance),
      prevEventHash: latest.eventHash,
      timestamp: nowIso(),
    });
    await appendEvent(collections, event);
    const ticket = await materialize(collections, event);

    if (data.eventType === "APPROVED" && data.autoExecuteOnApprove !== false) {
      // Immediate re-verification of the human PM gate before touching any brokerage adapter.
      if (!isHumanPm(data.actor)) {
        throw new ForbiddenActorError(
          "FORBIDDEN_ACTOR: auto-execution requires approval by a human PM",
          data.actor,
          "EXECUTED"
        );
      }
      const execution = await runExecution(collections, event);
      return {
        ticket: execution.ticket,
        event,
        executionEvent: execution.executionEvent,
        receipt: execution.receipt,
        storageMode: collections.mode,
      };
    }

    return { ticket, event, storageMode: collections.mode };
  } catch (error) {
    if (error instanceof ForbiddenActorError) await postComplianceBlock(ticketId, error);
    throw error;
  }
}

export async function getTradeTicket(ticketId: string): Promise<TradeTicketDocument | null> {
  const collections = await getCollections();
  return collections.trade_tickets.findOne({ ticketId });
}

export async function listTradeTickets(filter: { status?: FinancialEventType; ticker?: string } = {}): Promise<TicketsGetResponse> {
  const collections = await getCollections();
  const query: Record<string, unknown> = {};
  if (filter.status) query.status = filter.status;
  if (filter.ticker) query.ticker = filter.ticker.trim().toUpperCase();
  const tickets = await collections.trade_tickets.find(query, { sort: { updatedAt: -1 } });
  return { tickets, storageMode: collections.mode };
}

export async function listFinancialEvents(
  options: { ticketId?: string; verify?: boolean } = {}
): Promise<EventsGetResponse> {
  const collections = await getCollections();
  const events = options.ticketId
    ? await collections.financial_events.find({ ticketId: options.ticketId }, { sort: { sequence: 1 } })
    : await collections.financial_events.find({}, { sort: { timestamp: 1, sequence: 1 } });
  const response: EventsGetResponse = { events, storageMode: collections.mode };
  if (options.verify) response.verification = verifyEventChain(events);
  return response;
}
