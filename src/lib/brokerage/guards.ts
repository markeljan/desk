import type { ActorIdentity, BrokerageAdapterName, OrderSpec } from "@/lib/contracts";

/** Thrown when an adapter is invoked without a verified human-PM approval. */
export class BrokerageAuthorizationError extends Error {
  readonly status = 403;
  readonly code = "BROKERAGE_HUMAN_APPROVAL_REQUIRED";
  constructor(adapter: BrokerageAdapterName, approvedBy: ActorIdentity | undefined) {
    super(
      `${adapter} refused: orders require approval by a human Portfolio Manager (kind=human, role=pm); got ${
        approvedBy ? `${approvedBy.kind}:${approvedBy.role} (${approvedBy.actorId})` : "no approver"
      }`
    );
    this.name = "BrokerageAuthorizationError";
  }
}

/** Thrown when an adapter is not configured / not opted in. */
export class BrokerageConfigurationError extends Error {
  readonly status = 503;
  readonly code = "BROKERAGE_NOT_CONFIGURED";
  constructor(message: string) {
    super(message);
    this.name = "BrokerageConfigurationError";
  }
}

/** Thrown when the venue / MCP server rejects or fails the order. */
export class BrokerageExecutionError extends Error {
  readonly status = 502;
  readonly code = "BROKERAGE_EXECUTION_FAILED";
  constructor(message: string, readonly meta?: Record<string, unknown>) {
    super(message);
    this.name = "BrokerageExecutionError";
  }
}

export function assertHumanPmApproval(adapter: BrokerageAdapterName, approvedBy: ActorIdentity | undefined): void {
  if (!approvedBy || approvedBy.kind !== "human" || approvedBy.role !== "pm") {
    throw new BrokerageAuthorizationError(adapter, approvedBy);
  }
}

export function assertExecutableOrder(adapter: BrokerageAdapterName, orderSpec: OrderSpec, approvalEventId: string): void {
  if (!approvalEventId || typeof approvalEventId !== "string") {
    throw new BrokerageExecutionError(`${adapter} refused: missing approvalEventId`);
  }
  if (!orderSpec?.ticker || !Number.isFinite(orderSpec.quantity) || orderSpec.quantity <= 0) {
    throw new BrokerageExecutionError(`${adapter} refused: invalid order (ticker/quantity)`);
  }
  if (orderSpec.orderType === "LIMIT" && !(typeof orderSpec.limitPrice === "number" && orderSpec.limitPrice > 0)) {
    throw new BrokerageExecutionError(`${adapter} refused: LIMIT order requires a positive limitPrice`);
  }
}

export function roundCents(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
