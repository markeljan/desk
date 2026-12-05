import { z } from "zod";
import { ActorIdentity, ActorIdentitySchema, BoardChannelSlug, BoardChannelSlugSchema } from "./board";
import { ExecutionReceipt, ExecutionReceiptSchema } from "./brokerage";

export type FinancialEventType =
  | "PROPOSED"
  | "DELIBERATED"
  | "APPROVED"
  | "REJECTED"
  | "EXECUTED"
  | "EXECUTION_FAILED";

export interface OrderSpec {
  ticker: string;
  side: "BUY" | "SELL";
  quantity: number;
  orderType: "MARKET" | "LIMIT";
  limitPrice?: number;
  notionalEstimateUsd: number;
  timeInForce: "DAY" | "IOC";
  stopLossPrice?: number;
}

export interface PolicyCheck {
  ruleId: string;
  passed: boolean;
  detail: string;
}

export interface FinancialEventProvenance {
  signalId: string;
  sourceDropIds: string[];
  boardMessageIds: string[];
  cogneeQuery: string;
  cogneeCitations: string[];
}

export interface FinancialEventDocument {
  _id?: string;
  eventId: string;
  ticketId: string;
  sequence: number;
  eventType: FinancialEventType;
  actor: ActorIdentity;
  orderSpec: OrderSpec;
  rationale: string;
  policyChecks: PolicyCheck[];
  provenance: FinancialEventProvenance;
  executionReceipt?: ExecutionReceipt;
  prevEventHash: string;
  eventHash: string;
  timestamp: string;
}

export interface TradeTicketDocument {
  _id?: string;
  ticketId: string;
  status: FinancialEventType;
  ticker: string;
  orderSpec: OrderSpec;
  proposedBy: ActorIdentity;
  deliberatedBy?: ActorIdentity;
  approvedBy?: ActorIdentity;
  signalId: string;
  channelSlug: BoardChannelSlug;
  threadRootMessageId?: string;
  latestEventId: string;
  latestEventHash: string;
  eventCount: number;
  policyChecks: PolicyCheck[];
  provenance: FinancialEventProvenance;
  executionReceipt?: ExecutionReceipt;
  rationale: string;
  createdAt: string;
  updatedAt: string;
}

export const ALLOWED_TRANSITIONS: Record<FinancialEventType, FinancialEventType[]> = {
  PROPOSED: ["DELIBERATED", "REJECTED"],
  DELIBERATED: ["APPROVED", "REJECTED"],
  APPROVED: ["EXECUTED", "EXECUTION_FAILED"],
  REJECTED: [],
  EXECUTED: [],
  EXECUTION_FAILED: [],
};

export const FinancialEventTypeSchema = z.enum([
  "PROPOSED",
  "DELIBERATED",
  "APPROVED",
  "REJECTED",
  "EXECUTED",
  "EXECUTION_FAILED",
]);

export const OrderSpecSchema = z.object({
  ticker: z.string().min(1).max(12),
  side: z.enum(["BUY", "SELL"]),
  quantity: z.number().positive(),
  orderType: z.enum(["MARKET", "LIMIT"]),
  limitPrice: z.number().positive().optional(),
  notionalEstimateUsd: z.number().positive(),
  timeInForce: z.enum(["DAY", "IOC"]),
  stopLossPrice: z.number().positive().optional(),
});

export const PolicyCheckSchema = z.object({
  ruleId: z.string().min(1),
  passed: z.boolean(),
  detail: z.string(),
});

export const FinancialEventProvenanceSchema = z.object({
  signalId: z.string(),
  sourceDropIds: z.array(z.string()),
  boardMessageIds: z.array(z.string()),
  cogneeQuery: z.string(),
  cogneeCitations: z.array(z.string()),
});

export const ProposeTicketRequestSchema = z.object({
  actor: ActorIdentitySchema,
  orderSpec: OrderSpecSchema,
  rationale: z.string().min(1),
  policyChecks: z.array(PolicyCheckSchema).default([]),
  provenance: FinancialEventProvenanceSchema,
  channelSlug: BoardChannelSlugSchema.default("desk-equities"),
  threadRootMessageId: z.string().optional(),
});

export const TransitionTicketRequestSchema = z.object({
  eventType: FinancialEventTypeSchema,
  actor: ActorIdentitySchema,
  rationale: z.string().min(1),
  orderSpec: OrderSpecSchema.partial().optional(),
  policyChecks: z.array(PolicyCheckSchema).optional(),
  provenance: FinancialEventProvenanceSchema.partial().optional(),
  executionReceipt: ExecutionReceiptSchema.optional(),
  autoExecuteOnApprove: z.boolean().default(true),
});
