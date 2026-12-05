import { z } from "zod";
import { ActorIdentity } from "./board";
import type { OrderSpec } from "./financial-event";

export type BrokerageAdapterName = "paper_deterministic" | "robinhood_mcp";

export interface ExecutionReceipt {
  adapterName: BrokerageAdapterName;
  externalOrderId: string;
  status: "FILLED" | "SUBMITTED" | "REJECTED";
  filledQty: number;
  avgFillPrice: number;
  totalNotionalUsd: number;
  executedAt: string;
  rawAdapterMeta?: Record<string, unknown>;
}

export interface BrokerageHealthStatus {
  ok: boolean;
  mode: "live" | "simulated";
  detail: string;
}

export interface BrokerageExecutionAdapter {
  readonly name: BrokerageAdapterName;
  healthCheck(): Promise<BrokerageHealthStatus>;
  executeApprovedOrder(params: {
    ticketId: string;
    orderSpec: OrderSpec;
    approvedBy: ActorIdentity;
    approvalEventId: string;
  }): Promise<ExecutionReceipt>;
}

export const ExecutionReceiptSchema = z.object({
  adapterName: z.enum(["paper_deterministic", "robinhood_mcp"]),
  externalOrderId: z.string().min(1),
  status: z.enum(["FILLED", "SUBMITTED", "REJECTED"]),
  filledQty: z.number().nonnegative(),
  avgFillPrice: z.number().nonnegative(),
  totalNotionalUsd: z.number().nonnegative(),
  executedAt: z.string(),
  rawAdapterMeta: z.record(z.unknown()).optional(),
});
