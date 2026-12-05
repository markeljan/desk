import { DEFAULT_HUMAN_PM } from "@/lib/contracts";
import type {
  ActorIdentity,
  AlphaSignalDocument,
  BoardChannelDocument,
  BoardChannelSlug,
  BoardCitation,
  BoardGetResponse,
  BoardMessageDocument,
  BoardPostRequest,
  BoardPostResponse,
  ChainVerificationResult,
  ConnectorIngestRequest,
  ConnectorIngestResponse,
  DeliberateRequest,
  DeliberateResponse,
  EventsGetResponse,
  ExecutionReceipt,
  FinancialEventDocument,
  FinancialEventProvenance,
  HealthResponse,
  IngestRequest,
  MemoryCitation,
  MemoryGraphEdge,
  MemoryGraphNode,
  MemoryQueryRequest,
  MemoryQueryResponse,
  OrderSpec,
  PolicyCheck,
  SanitizedDropDocument,
  SourceConnectorType,
  SponsorHealthEntry,
  StorageMode,
  TicketActionResponse,
  TicketsGetResponse,
  TradeTicketDocument,
} from "@/lib/contracts";

/**
 * Typed, never-throwing client for the Desk control-plane API.
 *
 * Every call resolves to an `ApiResult<T>` — network failures, timeouts, HTML
 * error pages and malformed JSON are all folded into `{ ok: false }`. Successful
 * payloads are passed through defensive normalizers so components can trust the
 * contract types even when an endpoint returns a partial document.
 */

export type ApiResult<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; error: string; code?: string };

const DEFAULT_TIMEOUT_MS = 20_000;
/** Agent deliberation runs a live two-agent Claude loop; give it real headroom. */
const DELIBERATE_TIMEOUT_MS = 180_000;
const INGEST_TIMEOUT_MS = 90_000;

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function num(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function optNum(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function strArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function objArray(value: unknown): Json[] {
  return Array.isArray(value) ? value.filter(isObject) : [];
}

async function request<T>(
  path: string,
  init: RequestInit | undefined,
  normalize: (raw: unknown) => T,
  timeoutMs: number = DEFAULT_TIMEOUT_MS
): Promise<ApiResult<T>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(path, {
      cache: "no-store",
      ...init,
      headers: { Accept: "application/json", ...(init?.headers ?? {}) },
      signal: controller.signal,
    });

    let parsed: unknown = null;
    let parseFailed = false;
    const text = await response.text();
    if (text.length > 0) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parseFailed = true;
      }
    }

    if (!response.ok) {
      const body = isObject(parsed) ? parsed : {};
      const message =
        str(body.error) ||
        str(body.message) ||
        (response.status === 404
          ? `${path.split("?")[0]} is not available yet`
          : `Request failed with HTTP ${response.status}`);
      return { ok: false, status: response.status, error: message, code: str(body.code) || undefined };
    }

    if (parseFailed) {
      return { ok: false, status: response.status, error: "Endpoint returned a non-JSON response" };
    }

    return { ok: true, status: response.status, data: normalize(parsed) };
  } catch (error) {
    const aborted = error instanceof DOMException && error.name === "AbortError";
    return {
      ok: false,
      status: 0,
      error: aborted
        ? `Timed out after ${Math.round(timeoutMs / 1000)}s`
        : error instanceof Error && error.message
          ? error.message
          : "Network request failed",
    };
  } finally {
    clearTimeout(timer);
  }
}

function jsonInit(method: "POST", body: unknown): RequestInit {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

/* ───────────────────────────── normalizers ───────────────────────────── */

const UNKNOWN_ACTOR: ActorIdentity = {
  actorId: "system:unknown",
  displayName: "Unknown Actor",
  kind: "system",
  role: "execution_desk",
};

function normalizeActor(raw: unknown): ActorIdentity {
  if (!isObject(raw)) return UNKNOWN_ACTOR;
  const kind = raw.kind === "human" || raw.kind === "coder_agent" || raw.kind === "system" ? raw.kind : "system";
  const role =
    raw.role === "pm" ||
    raw.role === "analyst" ||
    raw.role === "risk_officer" ||
    raw.role === "execution_desk" ||
    raw.role === "data_ingestor"
      ? raw.role
      : "execution_desk";
  const actor: ActorIdentity = {
    actorId: str(raw.actorId, UNKNOWN_ACTOR.actorId),
    displayName: str(raw.displayName, str(raw.actorId, UNKNOWN_ACTOR.displayName)),
    kind,
    role,
  };
  if (isObject(raw.coderWorkspace)) {
    const ws = raw.coderWorkspace;
    actor.coderWorkspace = {
      workspaceId: str(ws.workspaceId, "workspace"),
      templateName: str(ws.templateName, "desk-analyst-sandbox"),
      verifiedVia:
        ws.verifiedVia === "coder_api" || ws.verifiedVia === "coder_mcp" ? ws.verifiedVia : "simulated_boundary",
      secretsIsolated: true,
    };
  }
  return actor;
}

function normalizeStorageMode(raw: unknown): StorageMode {
  return raw === "mongodb_live" ? "mongodb_live" : "memory_fallback";
}

function normalizeDrop(raw: unknown): SanitizedDropDocument | null {
  if (!isObject(raw) || typeof raw.dropId !== "string") return null;
  const sanitization = isObject(raw.sanitization) ? raw.sanitization : {};
  const memorySync = isObject(raw.memorySync) ? raw.memorySync : {};
  return {
    _id: typeof raw._id === "string" ? raw._id : undefined,
    dropId: raw.dropId,
    sourceType: str(raw.sourceType, "file_upload") as SourceConnectorType,
    sourceName: str(raw.sourceName, raw.dropId),
    contentHash: str(raw.contentHash),
    rawPreview: str(raw.rawPreview),
    sanitizedText: str(raw.sanitizedText),
    structuredRecords: objArray(raw.structuredRecords),
    tickers: strArray(raw.tickers),
    sanitization: {
      piiRedactedCount: num(sanitization.piiRedactedCount),
      promptInjectionFlags: strArray(sanitization.promptInjectionFlags),
      normalizedRecordsCount: num(sanitization.normalizedRecordsCount),
      extractedTickers: strArray(sanitization.extractedTickers),
      warnings: strArray(sanitization.warnings),
    },
    memorySync: {
      provider: memorySync.provider === "cognee_live" ? "cognee_live" : "local_graph_fallback",
      datasetName: str(memorySync.datasetName, "desk_memory"),
      status:
        memorySync.status === "indexed" || memorySync.status === "failed" ? memorySync.status : "fallback_indexed",
      syncedAt: str(memorySync.syncedAt),
      latencyMs: num(memorySync.latencyMs),
    },
    submittedBy: normalizeActor(raw.submittedBy),
    createdAt: str(raw.createdAt),
  };
}

function normalizeSignal(raw: unknown): AlphaSignalDocument | null {
  if (!isObject(raw) || typeof raw.signalId !== "string") return null;
  const direction =
    raw.direction === "LONG" || raw.direction === "SHORT" || raw.direction === "HEDGE" ? raw.direction : "WATCH";
  const status =
    raw.status === "deliberating" || raw.status === "ticketed" || raw.status === "dismissed" ? raw.status : "active";
  return {
    _id: typeof raw._id === "string" ? raw._id : undefined,
    signalId: raw.signalId,
    ticker: str(raw.ticker, "—").toUpperCase(),
    direction,
    conviction: Math.min(1, Math.max(0, num(raw.conviction))),
    headline: str(raw.headline),
    thesis: str(raw.thesis),
    memoryInsights: strArray(raw.memoryInsights),
    policyFlags: strArray(raw.policyFlags),
    sourceDropIds: strArray(raw.sourceDropIds),
    memoryMode: raw.memoryMode === "cognee_live" ? "cognee_live" : "local_graph_fallback",
    llmMode: raw.llmMode === "claude_live" ? "claude_live" : "deterministic_fallback",
    status,
    createdAt: str(raw.createdAt),
  };
}

const CHANNEL_SLUGS: readonly BoardChannelSlug[] = ["desk-equities", "risk-compliance", "executions"];

function normalizeChannelSlug(raw: unknown): BoardChannelSlug {
  return CHANNEL_SLUGS.includes(raw as BoardChannelSlug) ? (raw as BoardChannelSlug) : "desk-equities";
}

function normalizeCitation(raw: Json): BoardCitation {
  const type =
    raw.type === "data_drop" || raw.type === "signal" || raw.type === "you_web" || raw.type === "policy_rule"
      ? raw.type
      : "cognee_memory";
  return {
    type,
    refId: str(raw.refId),
    label: str(raw.label, str(raw.refId, "Citation")),
    excerpt: str(raw.excerpt),
    url: typeof raw.url === "string" && raw.url.length > 0 ? raw.url : undefined,
  };
}

function normalizeMessage(raw: unknown): BoardMessageDocument | null {
  if (!isObject(raw) || typeof raw.messageId !== "string") return null;
  const message: BoardMessageDocument = {
    _id: typeof raw._id === "string" ? raw._id : undefined,
    messageId: raw.messageId,
    channelSlug: normalizeChannelSlug(raw.channelSlug),
    parentId: typeof raw.parentId === "string" && raw.parentId.length > 0 ? raw.parentId : null,
    author: normalizeActor(raw.author),
    body: str(raw.body),
    citations: objArray(raw.citations).map(normalizeCitation),
    attachedSignalId: typeof raw.attachedSignalId === "string" ? raw.attachedSignalId : undefined,
    attachedTicketId: typeof raw.attachedTicketId === "string" ? raw.attachedTicketId : undefined,
    createdAt: str(raw.createdAt),
  };
  if (isObject(raw.claim)) {
    const claim = raw.claim;
    message.claim = {
      status:
        claim.status === "claimed" || claim.status === "completed" || claim.status === "failed"
          ? claim.status
          : "open",
      claimedBy: isObject(claim.claimedBy) ? normalizeActor(claim.claimedBy) : undefined,
      claimedAt: typeof claim.claimedAt === "string" ? claim.claimedAt : undefined,
      leaseExpiresAt: typeof claim.leaseExpiresAt === "string" ? claim.leaseExpiresAt : undefined,
    };
  }
  return message;
}

function normalizeChannel(raw: unknown): BoardChannelDocument | null {
  if (!isObject(raw) || !CHANNEL_SLUGS.includes(raw.slug as BoardChannelSlug)) return null;
  return {
    _id: typeof raw._id === "string" ? raw._id : undefined,
    slug: raw.slug as BoardChannelSlug,
    name: str(raw.name, `#${String(raw.slug)}`),
    description: str(raw.description),
    createdAt: str(raw.createdAt),
  };
}

function normalizeOrderSpec(raw: unknown): OrderSpec {
  const spec = isObject(raw) ? raw : {};
  return {
    ticker: str(spec.ticker, "—").toUpperCase(),
    side: spec.side === "SELL" ? "SELL" : "BUY",
    quantity: num(spec.quantity),
    orderType: spec.orderType === "MARKET" ? "MARKET" : "LIMIT",
    limitPrice: optNum(spec.limitPrice),
    notionalEstimateUsd: num(spec.notionalEstimateUsd),
    timeInForce: spec.timeInForce === "IOC" ? "IOC" : "DAY",
    stopLossPrice: optNum(spec.stopLossPrice),
  };
}

function normalizePolicyChecks(raw: unknown): PolicyCheck[] {
  return objArray(raw).map((check) => ({
    ruleId: str(check.ruleId, "POLICY"),
    passed: check.passed === true,
    detail: str(check.detail),
  }));
}

function normalizeProvenance(raw: unknown): FinancialEventProvenance {
  const prov = isObject(raw) ? raw : {};
  return {
    signalId: str(prov.signalId),
    sourceDropIds: strArray(prov.sourceDropIds),
    boardMessageIds: strArray(prov.boardMessageIds),
    cogneeQuery: str(prov.cogneeQuery),
    cogneeCitations: strArray(prov.cogneeCitations),
  };
}

function normalizeReceipt(raw: unknown): ExecutionReceipt | undefined {
  if (!isObject(raw)) return undefined;
  return {
    adapterName: raw.adapterName === "robinhood_mcp" ? "robinhood_mcp" : "paper_deterministic",
    externalOrderId: str(raw.externalOrderId),
    status: raw.status === "SUBMITTED" || raw.status === "REJECTED" ? raw.status : "FILLED",
    filledQty: num(raw.filledQty),
    avgFillPrice: num(raw.avgFillPrice),
    totalNotionalUsd: num(raw.totalNotionalUsd),
    executedAt: str(raw.executedAt),
    rawAdapterMeta: isObject(raw.rawAdapterMeta) ? raw.rawAdapterMeta : undefined,
  };
}

const EVENT_TYPES = ["PROPOSED", "DELIBERATED", "APPROVED", "REJECTED", "EXECUTED", "EXECUTION_FAILED"] as const;

function normalizeEventType(raw: unknown): FinancialEventDocument["eventType"] {
  return (EVENT_TYPES as readonly unknown[]).includes(raw) ? (raw as FinancialEventDocument["eventType"]) : "PROPOSED";
}

function normalizeEvent(raw: unknown): FinancialEventDocument | null {
  if (!isObject(raw) || typeof raw.eventId !== "string") return null;
  return {
    _id: typeof raw._id === "string" ? raw._id : undefined,
    eventId: raw.eventId,
    ticketId: str(raw.ticketId),
    sequence: num(raw.sequence),
    eventType: normalizeEventType(raw.eventType),
    actor: normalizeActor(raw.actor),
    orderSpec: normalizeOrderSpec(raw.orderSpec),
    rationale: str(raw.rationale),
    policyChecks: normalizePolicyChecks(raw.policyChecks),
    provenance: normalizeProvenance(raw.provenance),
    executionReceipt: normalizeReceipt(raw.executionReceipt),
    prevEventHash: str(raw.prevEventHash),
    eventHash: str(raw.eventHash),
    timestamp: str(raw.timestamp),
  };
}

function normalizeTicket(raw: unknown): TradeTicketDocument | null {
  if (!isObject(raw) || typeof raw.ticketId !== "string") return null;
  const orderSpec = normalizeOrderSpec(raw.orderSpec);
  return {
    _id: typeof raw._id === "string" ? raw._id : undefined,
    ticketId: raw.ticketId,
    status: normalizeEventType(raw.status),
    ticker: str(raw.ticker, orderSpec.ticker).toUpperCase(),
    orderSpec,
    proposedBy: normalizeActor(raw.proposedBy),
    deliberatedBy: isObject(raw.deliberatedBy) ? normalizeActor(raw.deliberatedBy) : undefined,
    approvedBy: isObject(raw.approvedBy) ? normalizeActor(raw.approvedBy) : undefined,
    signalId: str(raw.signalId),
    channelSlug: normalizeChannelSlug(raw.channelSlug),
    threadRootMessageId: typeof raw.threadRootMessageId === "string" ? raw.threadRootMessageId : undefined,
    latestEventId: str(raw.latestEventId),
    latestEventHash: str(raw.latestEventHash),
    eventCount: num(raw.eventCount),
    policyChecks: normalizePolicyChecks(raw.policyChecks),
    provenance: normalizeProvenance(raw.provenance),
    executionReceipt: normalizeReceipt(raw.executionReceipt),
    rationale: str(raw.rationale),
    createdAt: str(raw.createdAt),
    updatedAt: str(raw.updatedAt, str(raw.createdAt)),
  };
}

function compact<T>(items: Array<T | null>): T[] {
  return items.filter((item): item is T => item !== null);
}

function list<T>(raw: unknown, normalize: (item: unknown) => T | null): T[] {
  return Array.isArray(raw) ? compact(raw.map(normalize)) : [];
}

function normalizeSponsor(raw: unknown, fallbackName: string): SponsorHealthEntry {
  const entry = isObject(raw) ? raw : {};
  const state =
    entry.state === "live" ||
    entry.state === "fallback" ||
    entry.state === "simulated" ||
    entry.state === "disabled" ||
    entry.state === "error"
      ? entry.state
      : "disabled";
  return {
    name: str(entry.name, fallbackName),
    state,
    detail: str(entry.detail, isObject(raw) ? "" : "No status reported"),
    latencyMs: optNum(entry.latencyMs),
  };
}

function normalizeHealth(raw: unknown): HealthResponse {
  const body = isObject(raw) ? raw : {};
  const sponsors = isObject(body.sponsors) ? body.sponsors : {};
  return {
    ok: body.ok === true,
    timestamp: str(body.timestamp),
    demoFallbackEnabled: body.demoFallbackEnabled !== false,
    brokerageAdapter: body.brokerageAdapter === "robinhood_mcp" ? "robinhood_mcp" : "paper_deterministic",
    sponsors: {
      mongodb: normalizeSponsor(sponsors.mongodb, "MongoDB Atlas"),
      cognee: normalizeSponsor(sponsors.cognee, "Cognee Graph"),
      coder: normalizeSponsor(sponsors.coder, "Coder Boundary"),
      claude: normalizeSponsor(sponsors.claude, "Claude"),
      you: normalizeSponsor(sponsors.you, "You.com"),
      brokerage: normalizeSponsor(sponsors.brokerage, "Brokerage"),
    },
  };
}

function normalizeVerification(raw: unknown): ChainVerificationResult | undefined {
  if (!isObject(raw)) return undefined;
  return {
    valid: raw.valid === true,
    checkedCount: num(raw.checkedCount),
    brokenEventIds: strArray(raw.brokenEventIds),
    detail: str(raw.detail),
  };
}

const NODE_TYPES = ["ticker", "trade_fill", "policy_rule", "catalyst", "entity"] as const;

function normalizeMemory(raw: unknown, query: string): MemoryQueryResponse {
  const body = isObject(raw) ? raw : {};
  const nodes: MemoryGraphNode[] = objArray(body.nodes)
    .filter((node) => typeof node.id === "string" && node.id.length > 0)
    .map((node) => ({
      id: node.id as string,
      label: str(node.label, node.id as string),
      type: (NODE_TYPES as readonly unknown[]).includes(node.type) ? (node.type as MemoryGraphNode["type"]) : "entity",
      sourceDropId: typeof node.sourceDropId === "string" ? node.sourceDropId : undefined,
    }));
  const nodeIds = new Set(nodes.map((node) => node.id));
  const edges: MemoryGraphEdge[] = objArray(body.edges)
    .filter((edge) => nodeIds.has(str(edge.from)) && nodeIds.has(str(edge.to)))
    .map((edge) => ({ from: str(edge.from), to: str(edge.to), relation: str(edge.relation, "related_to") }));
  const citations: MemoryCitation[] = objArray(body.citations).map((citation) => ({
    refId: str(citation.refId),
    label: str(citation.label, str(citation.refId, "Citation")),
    excerpt: str(citation.excerpt),
    sourceType: str(citation.sourceType, "cognee_graph") as MemoryCitation["sourceType"],
  }));
  return {
    query: str(body.query, query),
    provider: body.provider === "cognee_live" ? "cognee_live" : "local_graph_fallback",
    answer: str(body.answer),
    nodes,
    edges,
    citations,
    latencyMs: num(body.latencyMs),
  };
}

/** Throwing inside a normalizer is caught by `request` and reported as a clean API error. */
function required<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw new Error(`Malformed response: missing ${what}`);
  return value;
}

/* ───────────────────────────── response shapes ───────────────────────────── */

export interface DropsListResponse {
  drops: SanitizedDropDocument[];
  total: number;
  storageMode: StorageMode;
}

export interface IngestResponse {
  drop: SanitizedDropDocument;
  deduplicated: boolean;
}

export interface SignalsListResponse {
  signals: AlphaSignalDocument[];
}

export interface ResetResponse {
  ok: boolean;
  storageMode: StorageMode;
}

export interface TransitionBody {
  eventType: "APPROVED" | "REJECTED";
  rationale: string;
}

/* ───────────────────────────── endpoints ───────────────────────────── */

export const deskApi = {
  /** GET /api/health */
  health(): Promise<ApiResult<HealthResponse>> {
    return request("/api/health", undefined, normalizeHealth, 10_000);
  },

  /** GET /api/ingest */
  drops(): Promise<ApiResult<DropsListResponse>> {
    return request("/api/ingest", undefined, (raw) => {
      const body = isObject(raw) ? raw : {};
      const drops = list(body.drops, normalizeDrop);
      return { drops, total: num(body.total, drops.length), storageMode: normalizeStorageMode(body.storageMode) };
    });
  },

  /** POST /api/ingest (JSON `IngestRequest`) */
  ingestJson(payload: IngestRequest): Promise<ApiResult<IngestResponse>> {
    return request(
      "/api/ingest",
      jsonInit("POST", payload),
      (raw) => {
        const body = isObject(raw) ? raw : {};
        return { drop: required(normalizeDrop(body.drop), "drop"), deduplicated: body.deduplicated === true };
      },
      INGEST_TIMEOUT_MS
    );
  },

  /** POST /api/ingest (multipart/form-data: file, sourceType, sourceName) */
  ingestFile(
    file: File,
    sourceType: SourceConnectorType = "file_upload",
    sourceName: string = file.name
  ): Promise<ApiResult<IngestResponse>> {
    const form = new FormData();
    form.append("file", file, file.name);
    form.append("sourceType", sourceType);
    form.append("sourceName", sourceName);
    // No explicit Content-Type: the browser must set the multipart boundary itself.
    return request(
      "/api/ingest",
      { method: "POST", body: form },
      (raw) => {
        const body = isObject(raw) ? raw : {};
        return { drop: required(normalizeDrop(body.drop), "drop"), deduplicated: body.deduplicated === true };
      },
      INGEST_TIMEOUT_MS
    );
  },

  /** POST /api/ingest/connector */
  connector(payload: ConnectorIngestRequest): Promise<ApiResult<ConnectorIngestResponse>> {
    return request(
      "/api/ingest/connector",
      jsonInit("POST", payload),
      (raw) => {
        const body = isObject(raw) ? raw : {};
        const mode = body.mode === "live" || body.mode === "fallback" ? body.mode : "emulated";
        return {
          drop: required(normalizeDrop(body.drop), "drop"),
          connector: str(body.connector, payload.connector),
          mode,
          deduplicated: body.deduplicated === true,
          message: typeof body.message === "string" ? body.message : undefined,
        };
      },
      INGEST_TIMEOUT_MS
    );
  },

  /** POST /api/memory/query */
  memoryQuery(payload: MemoryQueryRequest): Promise<ApiResult<MemoryQueryResponse>> {
    return request(
      "/api/memory/query",
      jsonInit("POST", payload),
      (raw) => normalizeMemory(raw, payload.query),
      60_000
    );
  },

  /** GET /api/signals */
  signals(): Promise<ApiResult<SignalsListResponse>> {
    return request("/api/signals", undefined, (raw) => ({
      signals: list(isObject(raw) ? raw.signals : undefined, normalizeSignal),
    }));
  },

  /** POST /api/signals */
  createSignal(payload: {
    dropId?: string;
    ticker?: string;
    query?: string;
    forceFallback?: boolean;
  }): Promise<ApiResult<{ signal: AlphaSignalDocument }>> {
    return request(
      "/api/signals",
      jsonInit("POST", payload),
      (raw) => ({ signal: required(normalizeSignal(isObject(raw) ? raw.signal : undefined), "signal") }),
      90_000
    );
  },

  /** GET /api/board (optionally `?channel=`) */
  board(channel?: BoardChannelSlug): Promise<ApiResult<BoardGetResponse>> {
    const path = channel ? `/api/board?channel=${encodeURIComponent(channel)}` : "/api/board";
    return request(path, undefined, (raw) => {
      const body = isObject(raw) ? raw : {};
      return {
        channels: list(body.channels, normalizeChannel),
        messages: list(body.messages, normalizeMessage),
        storageMode: normalizeStorageMode(body.storageMode),
      };
    });
  },

  /** POST /api/board — always posts as the Human PM */
  postBoard(payload: {
    channelSlug: BoardChannelSlug;
    parentId: string | null;
    body: string;
    citations?: BoardCitation[];
  }): Promise<ApiResult<BoardPostResponse>> {
    const requestBody: BoardPostRequest = {
      action: "post",
      channelSlug: payload.channelSlug,
      parentId: payload.parentId,
      author: DEFAULT_HUMAN_PM,
      body: payload.body,
      citations: payload.citations ?? [],
    };
    return request("/api/board", jsonInit("POST", requestBody), (raw) => {
      const body = isObject(raw) ? raw : {};
      return {
        message: required(normalizeMessage(body.message), "message"),
        storageMode: normalizeStorageMode(body.storageMode),
      };
    });
  },

  /** POST /api/board/reset — 1-click demo replay / seed reset */
  resetBoard(): Promise<ApiResult<ResetResponse>> {
    return request(
      "/api/board/reset",
      jsonInit("POST", {}),
      (raw) => {
        const body = isObject(raw) ? raw : {};
        return { ok: body.ok !== false, storageMode: normalizeStorageMode(body.storageMode) };
      },
      30_000
    );
  },

  /** GET /api/tickets */
  tickets(): Promise<ApiResult<TicketsGetResponse>> {
    return request("/api/tickets", undefined, (raw) => {
      const body = isObject(raw) ? raw : {};
      return { tickets: list(body.tickets, normalizeTicket), storageMode: normalizeStorageMode(body.storageMode) };
    });
  },

  /** POST /api/tickets/[ticketId]/transition — Human PM approval gate */
  transition(ticketId: string, payload: TransitionBody): Promise<ApiResult<TicketActionResponse>> {
    const init = jsonInit("POST", {
      eventType: payload.eventType,
      actor: DEFAULT_HUMAN_PM,
      rationale: payload.rationale,
      autoExecuteOnApprove: true,
    });
    return request(
      `/api/tickets/${encodeURIComponent(ticketId)}/transition`,
      {
        ...init,
        headers: {
          ...(init.headers as Record<string, string>),
          ...(payload.eventType === "APPROVED" ? { "X-Desk-PM-Confirmation": "human-pm-approved" } : {}),
        },
      },
      (raw) => {
        const body = isObject(raw) ? raw : {};
        return {
          ticket: required(normalizeTicket(body.ticket), "ticket"),
          event: required(normalizeEvent(body.event), "event"),
          executionEvent: normalizeEvent(body.executionEvent) ?? undefined,
          receipt: normalizeReceipt(body.receipt),
          storageMode: normalizeStorageMode(body.storageMode),
        };
      },
      60_000
    );
  },

  /** GET /api/events?verify=true[&ticketId=] */
  events(opts: { ticketId?: string | null; verify?: boolean } = {}): Promise<ApiResult<EventsGetResponse>> {
    const params = new URLSearchParams();
    if (opts.ticketId) params.set("ticketId", opts.ticketId);
    if (opts.verify !== false) params.set("verify", "true");
    const qs = params.toString();
    return request(`/api/events${qs ? `?${qs}` : ""}`, undefined, (raw) => {
      const body = isObject(raw) ? raw : {};
      return {
        events: list(body.events, normalizeEvent),
        verification: normalizeVerification(body.verification),
        storageMode: normalizeStorageMode(body.storageMode),
      };
    });
  },

  /** POST /api/agents/deliberate */
  deliberate(payload: DeliberateRequest): Promise<ApiResult<DeliberateResponse>> {
    return request(
      "/api/agents/deliberate",
      jsonInit("POST", payload),
      (raw) => {
        const body = isObject(raw) ? raw : {};
        return {
          signal: required(normalizeSignal(body.signal), "signal"),
          messages: list(body.messages, normalizeMessage),
          ticket: required(normalizeTicket(body.ticket), "ticket"),
          events: list(body.events, normalizeEvent),
          llmMode: body.llmMode === "claude_live" ? "claude_live" : "deterministic_fallback",
          memoryMode: body.memoryMode === "cognee_live" ? "cognee_live" : "local_graph_fallback",
          coderVerificationMode:
            body.coderVerificationMode === "coder_api" || body.coderVerificationMode === "coder_mcp"
              ? body.coderVerificationMode
              : "simulated_boundary",
        };
      },
      DELIBERATE_TIMEOUT_MS
    );
  },
};

export type DeskApi = typeof deskApi;
