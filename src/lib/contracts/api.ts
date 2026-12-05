import type {
  ActorIdentity,
  BoardChannelDocument,
  BoardChannelSlug,
  BoardCitation,
  BoardMessageDocument,
} from "./board";
import type { BrokerageAdapterName, ExecutionReceipt } from "./brokerage";
import type { StorageMode } from "./db";
import type { FinancialEventDocument, PolicyCheck, TradeTicketDocument } from "./financial-event";
import type { SanitizedDropDocument, SourceConnectorType } from "./ingest";
import type { AlphaSignalDocument } from "./signal";

export type SponsorStatusState = "live" | "fallback" | "simulated" | "disabled" | "error";

export interface SponsorHealthEntry {
  name: string;
  state: SponsorStatusState;
  detail: string;
  latencyMs?: number;
}

export interface HealthResponse {
  ok: boolean;
  timestamp: string;
  demoFallbackEnabled: boolean;
  brokerageAdapter: BrokerageAdapterName;
  sponsors: {
    mongodb: SponsorHealthEntry;
    cognee: SponsorHealthEntry;
    coder: SponsorHealthEntry;
    claude: SponsorHealthEntry;
    you: SponsorHealthEntry;
    brokerage: SponsorHealthEntry;
  };
}

export interface MemoryGraphNode {
  id: string;
  label: string;
  type: "ticker" | "trade_fill" | "policy_rule" | "catalyst" | "entity";
  sourceDropId?: string;
}

export interface MemoryGraphEdge {
  from: string;
  to: string;
  relation: string;
}

export interface MemoryCitation {
  refId: string;
  label: string;
  excerpt: string;
  sourceType: SourceConnectorType | "cognee_graph";
}

export interface MemoryQueryRequest {
  query: string;
  topK?: number;
  datasetName?: string;
  forceFallback?: boolean;
}

export interface MemoryQueryResponse {
  query: string;
  provider: "cognee_live" | "local_graph_fallback";
  answer: string;
  nodes: MemoryGraphNode[];
  edges: MemoryGraphEdge[];
  citations: MemoryCitation[];
  latencyMs: number;
}

export interface ConnectorIngestRequest {
  connector: "ems_fix_blotter" | "firm_policy" | "market_wire" | "you_news";
  query?: string;
  submittedBy?: ActorIdentity;
  forceFallback?: boolean;
}

export interface ConnectorIngestResponse {
  drop: SanitizedDropDocument;
  connector: string;
  mode: "live" | "emulated" | "fallback";
  deduplicated?: boolean;
  message?: string;
}

export interface BoardGetResponse {
  channels: BoardChannelDocument[];
  messages: BoardMessageDocument[];
  storageMode: StorageMode;
}

export interface BoardPostRequest {
  action?: "post" | "claim" | "complete";
  channelSlug?: BoardChannelSlug;
  parentId?: string | null;
  author?: ActorIdentity;
  body?: string;
  citations?: BoardCitation[];
  attachedSignalId?: string;
  attachedTicketId?: string;
  messageId?: string;
}

export interface BoardPostResponse {
  message: BoardMessageDocument;
  storageMode: StorageMode;
}

export interface ChainVerificationResult {
  valid: boolean;
  checkedCount: number;
  brokenEventIds: string[];
  detail: string;
}

export interface EventsGetResponse {
  events: FinancialEventDocument[];
  verification?: ChainVerificationResult;
  storageMode: StorageMode;
}

export interface TicketsGetResponse {
  tickets: TradeTicketDocument[];
  storageMode: StorageMode;
}

export interface TicketActionResponse {
  ticket: TradeTicketDocument;
  event: FinancialEventDocument;
  executionEvent?: FinancialEventDocument;
  receipt?: ExecutionReceipt;
  storageMode: StorageMode;
}

export interface DeliberateRequest {
  signalId?: string;
  ticker?: string;
  channelSlug?: BoardChannelSlug;
  forceFallback?: boolean;
}

export interface DeliberateResponse {
  signal: AlphaSignalDocument;
  messages: BoardMessageDocument[];
  ticket: TradeTicketDocument;
  events: FinancialEventDocument[];
  llmMode: "claude_live" | "deterministic_fallback";
  memoryMode: "cognee_live" | "local_graph_fallback";
  coderVerificationMode: "coder_api" | "coder_mcp" | "simulated_boundary";
}

export interface AgentChatRequest {
  channelSlug: BoardChannelSlug;
  parentId?: string | null;
  message: string;
  humanMessageId?: string;
  targetAgent?: "auto" | "analyst" | "risk_officer";
  forceFallback?: boolean;
}

export interface AutonomyMandate {
  enabled: boolean;
  maxAutoNotionalUsd: number;
  minConfidence: number;
  maxStopLossPct: number;
  allowedOrderTypes: Array<"LIMIT" | "MARKET">;
  requireRiskClear: boolean;
  preAuthorizedBy: string;
  updatedAt: string;
}

export interface AutonomyEvaluation {
  eligible: boolean;
  decision: "autonomous_executed" | "escalated_to_human";
  reason: string;
  checks: PolicyCheck[];
  mandate: AutonomyMandate;
}

export interface AutonomousTradeRequest {
  ticker?: string;
  side?: "BUY" | "SELL";
  quantity?: number;
  scenario?: "within_safe_limit" | "exceeds_safe_limit";
  channelSlug?: BoardChannelSlug;
  parentId?: string | null;
  rationale?: string;
  forceFallback?: boolean;
}

export interface AutonomousTradeResponse {
  signal: AlphaSignalDocument;
  messages: BoardMessageDocument[];
  ticket: TradeTicketDocument;
  events: FinancialEventDocument[];
  receipt?: ExecutionReceipt;
  autonomy: AutonomyEvaluation;
  llmMode: "claude_live" | "deterministic_fallback";
  memoryMode: "cognee_live" | "local_graph_fallback";
  coderVerificationMode: "coder_api" | "coder_mcp" | "simulated_boundary";
}

export interface AgentChatResponse {
  reply: BoardMessageDocument;
  ticket?: TradeTicketDocument;
  autonomy?: AutonomyEvaluation;
  llmMode: "claude_live" | "deterministic_fallback";
  memoryMode: "cognee_live" | "local_graph_fallback";
  coderVerificationMode: "coder_api" | "coder_mcp" | "simulated_boundary";
}
