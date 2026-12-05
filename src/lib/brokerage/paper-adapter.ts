import { createHash } from "node:crypto";
import type {
  ActorIdentity,
  BrokerageExecutionAdapter,
  BrokerageHealthStatus,
  ExecutionReceipt,
  OrderSpec,
} from "@/lib/contracts";
import { assertExecutableOrder, assertHumanPmApproval, roundCents } from "./guards";

/** Deterministic institutional reference quotes (USD). */
export const PAPER_REFERENCE_QUOTES: Readonly<Record<string, number>> = Object.freeze({
  NVDA: 144.5,
  AMD: 158.75,
  MSFT: 449.1,
  AVGO: 178.4,
  SMCI: 48.9,
});

/** Simulated half-spread applied to fills: +2 bps on BUY, -2 bps on SELL. */
export const PAPER_SPREAD_BPS = 2;

/** Reference quote for any ticker: fixed table, else a stable SHA-256-derived price in [25.00, 500.00). */
export function getPaperReferenceQuote(ticker: string): number {
  const symbol = ticker.trim().toUpperCase();
  const fixed = PAPER_REFERENCE_QUOTES[symbol];
  if (fixed !== undefined) return fixed;
  const digest = createHash("sha256").update(`desk-paper-quote:${symbol}`).digest("hex");
  const bucket = Number.parseInt(digest.slice(0, 8), 16) % 47_500;
  return roundCents(25 + bucket / 100);
}

export function computePaperFill(orderSpec: OrderSpec): {
  referencePrice: number;
  fillPrice: number;
  limitApplied: boolean;
} {
  const referencePrice = getPaperReferenceQuote(orderSpec.ticker);
  const direction = orderSpec.side === "BUY" ? 1 : -1;
  let fillPrice = roundCents(referencePrice * (1 + (direction * PAPER_SPREAD_BPS) / 10_000));
  let limitApplied = false;
  if (orderSpec.orderType === "LIMIT" && typeof orderSpec.limitPrice === "number") {
    // Never fill through the limit: BUY pays at most the limit, SELL receives at least the limit.
    const bounded =
      orderSpec.side === "BUY" ? Math.min(fillPrice, orderSpec.limitPrice) : Math.max(fillPrice, orderSpec.limitPrice);
    limitApplied = bounded !== fillPrice;
    fillPrice = roundCents(bounded);
  }
  return { referencePrice, fillPrice, limitApplied };
}

/**
 * Default, zero-risk execution venue. Deterministic quotes + tiny spread, always FILLED,
 * with a verifiable order id derived from (ticketId, approvalEventId).
 */
export class PaperDeterministicAdapter implements BrokerageExecutionAdapter {
  readonly name = "paper_deterministic" as const;

  async healthCheck(): Promise<BrokerageHealthStatus> {
    const quotes = Object.entries(PAPER_REFERENCE_QUOTES)
      .map(([symbol, price]) => `${symbol} ${price.toFixed(2)}`)
      .join(", ");
    return {
      ok: true,
      mode: "simulated",
      detail: `Paper deterministic desk (default safe mode): reference quotes ${quotes}; ±${PAPER_SPREAD_BPS} bps spread; instant FILLED receipts`,
    };
  }

  async executeApprovedOrder(params: {
    ticketId: string;
    orderSpec: OrderSpec;
    approvedBy: ActorIdentity;
    approvalEventId: string;
  }): Promise<ExecutionReceipt> {
    const { ticketId, orderSpec, approvedBy, approvalEventId } = params;
    assertHumanPmApproval(this.name, approvedBy);
    assertExecutableOrder(this.name, orderSpec, approvalEventId);

    const { referencePrice, fillPrice, limitApplied } = computePaperFill(orderSpec);
    const orderDigest = createHash("sha256")
      .update(`${ticketId}|${approvalEventId}|${orderSpec.ticker.toUpperCase()}|${orderSpec.side}|${orderSpec.quantity}`)
      .digest("hex");

    return {
      adapterName: this.name,
      externalOrderId: `PAPER-${orderDigest.slice(0, 16).toUpperCase()}`,
      status: "FILLED",
      filledQty: orderSpec.quantity,
      avgFillPrice: fillPrice,
      totalNotionalUsd: roundCents(fillPrice * orderSpec.quantity),
      executedAt: new Date().toISOString(),
      rawAdapterMeta: {
        venue: "PAPER-DESK",
        simulated: true,
        symbol: orderSpec.ticker.toUpperCase(),
        side: orderSpec.side,
        orderType: orderSpec.orderType,
        timeInForce: orderSpec.timeInForce,
        referencePrice,
        spreadBps: PAPER_SPREAD_BPS,
        limitPrice: orderSpec.limitPrice ?? null,
        limitApplied,
        stopLossPrice: orderSpec.stopLossPrice ?? null,
        approvalEventId,
        approvedBy: approvedBy.actorId,
      },
    };
  }
}
