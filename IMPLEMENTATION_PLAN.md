# Implementation Plan — **Desk**: Governed Agentic Trading Desk

> **Event:** tokens& Agentic Finance Hack (`https://tokensand.com/financehack`)  
> **Hard Deadline:** 4:30 PM today (~3h 20m remaining from 1:06 PM; **Code Freeze at 3:45 PM**)  
> **Team:** 2 builders (You + Sid) + `/swarm` parallel lanes  
> **Locked Stack:** Single Next.js 15 (App Router, TypeScript, Tailwind) app + MongoDB Atlas (`mongodb` driver) + Cognee over HTTP REST (Cloud or local Docker with Anthropic + FastEmbed) + Anthropic Claude agents (`@anthropic-ai/sdk`) + Coder Control Plane & Workspace MCP boundary + Live-first per-adapter fallback & UI Demo Replay toggle.

---

## 1. Goal & Product Thesis

Traditional trading firms run on siloed systems—EMS/FIX execution blotters, written risk mandates/ethos docs, and breaking market wires—while modern AI trading demos are either toy chat wrappers or unguarded scripts that fire market orders without auditability.

**Desk** bridges both worlds in a single split-pane workbench inspired by **Vercel Board**:
1. **Left Pane — Universal Drop-In Data Pipeline & Enterprise Connectors:** Emulated one-click connectors for traditional trading firms (**EMS/FIX Trade Blotter**, **Firm Ethos & Risk Mandate**, **Market Wire / optional You.com Live Wire**) plus a universal polymorphic ingestion bucket (`POST /api/ingest`) that accepts drag-and-drop files (CSV/JSON/MD/TXT) and continuous POST streams from background agents. Every drop flows through **Sanitization & Normalization → MongoDB Atlas (`data_drops`) → Cognee Knowledge Graph → Alpha Signal Cards**.
2. **Right Pane — Human + Agent Deliberation Board (Vercel Board-Inspired):** Shared channels (`#desk-equities`, `#risk-compliance`, `#executions`), threaded discussions, task claim leases, and **Coder-verified agent identities**. Claude-powered **Analyst** and **Risk Officer** agents deliberate on Alpha Signals by citing **Cognee graph memory** (linking past FIX fills + firm risk policy + live catalyst).
3. **Formal Financial Event Ledger & Human-Gated Brokerage Boundary:** Agents never call a brokerage directly. They propose structured Trade Tickets that move through an append-only, hash-chained **Financial Event** lifecycle (`PROPOSED → DELIBERATED → APPROVED → EXECUTED / REJECTED`) in MongoDB Atlas. Only an explicit **Human Approval** on the Board triggers the pluggable `BrokerageExecutionAdapter` (deterministic **Paper Desk** by default; clean drop-in slot for **Robinhood Agentic Trading MCP** at the end).

---

## 2. System Architecture & Sponsor Integration

```mermaid
flowchart LR
  subgraph Sources["Data Sources & Emulated Firm Connectors"]
    FIX["EMS / FIX Blotter Connector"]
    POL["Firm Ethos & Risk Policy Connector"]
    DROP["Drag-Drop Upload / Agent Continuous POST"]
    YOU["Optional: You.com Live Wire (POST /v1/search)"]
  end

  subgraph App["Next.js 15 Control Plane App (Port 3000)"]
    ING["POST /api/ingest\nSanitizer & Normalizer"]
    SIG["Signal Synthesizer\n(Claude + Cognee Recall)"]
    BOARD["Vercel Board-Inspired\nChannels, Threads & Claims"]
    LEDGER["Immutable Financial Event\nState Machine"]
    ADAPTER["Pluggable Brokerage Adapter\n(Paper Default / Robinhood MCP)"]
  end

  subgraph Sponsors["Core Sponsor Infrastructure"]
    MONGO[("MongoDB Atlas\ndata_drops, signals,\nboard_messages, trade_tickets,\nfinancial_events")]
    COGNEE[("Cognee REST API (Port 8000 / Cloud)\n/api/v1/add -> /cognify -> /search\nGraph + Vector Memory")]
    CODER["Coder Control Plane (Port 7080)\nIsolated Agent Workspaces\n+ .mcp.json Boundary"]
  end

  FIX --> ING
  POL --> ING
  DROP --> ING
  YOU -.-> ING

  ING --> MONGO
  ING --> COGNEE
  COGNEE --> SIG
  SIG --> MONGO
  SIG --> BOARD

  CODER -->|"MCP Tools Only\n(No Brokerage Secrets)"| BOARD
  CODER -->|"Continuous Data POST"| ING
  BOARD -->|"PROPOSED / DELIBERATED"| LEDGER
  LEDGER --> MONGO
  LEDGER -->|"Human APPROVED Gate"| ADAPTER
  ADAPTER -->|"EXECUTED Fill Receipt"| LEDGER
```

### Crisp Judge-Facing Talking Points (Sponsor Alignment)

| Track | Priority | Deep Integration Role | 15-Second Judge Pitch |
| :--- | :--- | :--- | :--- |
| **Coder** | **CORE** | Isolated workspaces (`infra/coder/`), `.mcp.json` control-plane boundary (`mcp/desk-mcp/`), verified agent identities. | *"Trading agents run inside isolated Coder workspaces where brokerage credentials and LLM API keys never exist on disk. Agents act strictly through our Coder-managed MCP server—they can ingest feeds, query memory, and propose tickets, while only the control plane can execute after human approval."* |
| **Cognee** | **CORE** | Persistent Graph + Vector memory (`POST /api/v1/add`, `/api/v1/cognify`, `/api/v1/search` with `GRAPH_COMPLETION`) connecting FIX history + Firm Policy + Live News + Prior Deliberations. | *"Naive RAG matches keywords. Cognee builds a live knowledge graph linking our firm's historical FIX blotter losses, our written risk mandate, and today's breaking catalyst—so the Risk Agent catches a policy violation tied to a specific past NVDA drawdown before a single dollar moves."* |
| **MongoDB Atlas** | **CORE** | Polymorphic document store for arbitrary data drops (`data_drops`), Vercel Board-style collaboration state (`board_channels`, `board_messages`), and immutable hash-chained Financial Events (`trade_tickets`, `financial_events`). | *"Traditional trading data is deeply polymorphic—FIX fills, markdown risk policies, news JSON, and agent threads don't fit rigid tables. MongoDB Atlas is our unified system of record from raw untrusted drop to cryptographically linked, append-only Financial Events."* |
| **You.com** | **OPTIONAL QUICK-WIN** | One-click "Pull Live Wire" connector (`POST https://ydc-index.io/v1/search` with `freshness: "day"` and `X-API-Key`) feeding the exact same `POST /api/ingest` pipeline. | *"One click pulls fresh, citation-backed market catalysts from You.com directly into our sanitization → Atlas → Cognee pipeline—zero bespoke glue."* (Gracefully disabled/skipped if `YOU_API_KEY` is unset.) |
| **Archil / Oasis** | **EXCLUDED** | Explicitly out of v1 critical path. | Post-3:15 PM stretch note only if core verification is 100% green. |

> [!IMPORTANT]
> **Critical Cognee + Anthropic Gotcha (Verified Against Live Docs):**
> 1. Anthropic is an LLM provider only (no embeddings). When running local Cognee Docker with `ANTHROPIC_API_KEY`, we MUST set `LLM_PROVIDER="anthropic"` **and** `EMBEDDING_PROVIDER="fastembed"` (`EMBEDDING_MODEL="sentence-transformers/all-MiniLM-L6-v2"`) or Cognee throws `ProviderConfigMismatchError`.
> 2. Cognee's `/api/v1/add` requires `multipart/form-data` (NOT JSON), whereas `/api/v1/cognify` and `/api/v1/search` take JSON.
> 3. **Port Allocation:** Next.js runs on `3000`, Coder runs on `7080` (`CODER_HTTP_ADDRESS=0.0.0.0:7080`), and local Cognee runs on `8000` to eliminate default-port collisions.

---

## 3. Frozen Shared Contracts (Phase 0 Freeze)

All `/swarm` lanes and both builders code strictly against these frozen TypeScript interfaces in `src/lib/contracts/`. **No lane may modify these schemas without coordinating a Phase 0 contract bump.**

### 3.1 MongoDB Atlas Collections (`src/lib/contracts/db.ts`)

1. **`data_drops`** — Polymorphic ingestion store (raw + sanitized + Cognee sync status)
   - Indexes: `{ createdAt: -1 }`, `{ tickers: 1, createdAt: -1 }`, `{ sourceType: 1 }`, `{ contentHash: 1 }`
2. **`signals`** — Synthesized Alpha Signal cards grounded in Cognee graph citations
   - Indexes: `{ createdAt: -1 }`, `{ ticker: 1 }`, `{ status: 1 }`
3. **`board_channels`** — Shared deliberation channels (`#desk-equities`, `#risk-compliance`, `#executions`)
   - Indexes: `{ slug: 1 }` (unique)
4. **`board_messages`** — Vercel Board-style messages, threads (`parentId`), task claims (`claim`), and attached signal/ticket refs
   - Indexes: `{ channelSlug: 1, createdAt: 1 }`, `{ parentId: 1, createdAt: 1 }`
5. **`trade_tickets`** — Current materialized view of a Trade Proposal (derived strictly from `financial_events`)
   - Indexes: `{ ticketId: 1 }` (unique), `{ status: 1, updatedAt: -1 }`, `{ ticker: 1 }`
6. **`financial_events`** — **Immutable append-only ledger** of every state transition (`PROPOSED`, `DELIBERATED`, `APPROVED`, `REJECTED`, `EXECUTED`, `EXECUTION_FAILED`) with SHA-256 `prevEventHash` + `eventHash`
   - Indexes: `{ ticketId: 1, sequence: 1 }` (unique), `{ timestamp: -1 }`

### 3.2 Sanitized Data Drop Contract (`src/lib/contracts/ingest.ts`)

```typescript
export type SourceConnectorType =
  | "ems_fix_blotter"   // Emulated traditional trading firm FIX/EMS trade history dump
  | "firm_policy"       // Emulated firm trading ethos, concentration & drawdown rules
  | "market_wire"       // Research note, earnings excerpt, or manual article drop
  | "you_news"          // Live You.com POST /v1/search citation-backed news pull
  | "file_upload"       // Drag-and-drop CSV / JSON / MD / TXT
  | "agent_stream";     // Continuous POST from an autonomous Coder workspace agent

export interface IngestRequest {
  sourceType: SourceConnectorType;
  sourceName: string;                   // e.g. "FIX-EMS-Blotter-Q4", "Firm-Risk-Mandate-v3"
  format: "csv" | "json" | "text" | "markdown" | "fix";
  rawPayload: string | Record<string, unknown> | Array<Record<string, unknown>>;
  submittedBy: ActorIdentity;           // Human user or Coder-verified workspace agent
  metadata?: Record<string, unknown>;
}

export interface SanitizationReport {
  piiRedactedCount: number;             // Emails, SSNs, account numbers, API keys stripped
  promptInjectionFlags: string[];       // Detected & neutralized instruction-override strings
  normalizedRecordsCount: number;       // Parsed rows/items
  extractedTickers: string[];           // Uppercase validated tickers e.g. ["NVDA", "AMD"]
  warnings: string[];
}

export interface SanitizedDropDocument {
  _id?: string;
  dropId: string;                       // "drop_<ulid/nanoid>"
  sourceType: SourceConnectorType;
  sourceName: string;
  contentHash: string;                  // SHA-256 of normalized text for dedupe & audit
  rawPreview: string;                   // Redacted preview (max 4KB)
  sanitizedText: string;                // Canonical text fed to Cognee
  structuredRecords: Array<Record<string, unknown>>; // Polymorphic normalized JSON rows
  tickers: string[];
  sanitization: SanitizationReport;
  memorySync: {
    provider: "cognee_live" | "local_graph_fallback";
    datasetName: string;                // Default: "desk_memory"
    status: "indexed" | "fallback_indexed" | "failed";
    syncedAt: string;
    latencyMs: number;
  };
  submittedBy: ActorIdentity;
  createdAt: string;
}
```

### 3.3 Actor Identity, Board & Task Claim Contract (`src/lib/contracts/board.ts`)

```typescript
export type ActorKind = "human" | "coder_agent" | "system";

export interface ActorIdentity {
  actorId: string;                      // e.g. "human:markel", "agent:analyst-nvda", "agent:risk-officer"
  displayName: string;
  kind: ActorKind;
  role: "pm" | "analyst" | "risk_officer" | "execution_desk" | "data_ingestor";
  coderWorkspace?: {
    workspaceId: string;                // Coder workspace ID / name
    templateName: string;               // e.g. "desk-analyst-sandbox"
    verifiedVia: "coder_mcp" | "coder_api" | "simulated_boundary";
    secretsIsolated: true;
  };
}

export interface TaskClaim {
  status: "open" | "claimed" | "completed" | "failed";
  claimedBy?: ActorIdentity;
  claimedAt?: string;
  leaseExpiresAt?: string;
}

export interface BoardMessageDocument {
  _id?: string;
  messageId: string;
  channelSlug: "desk-equities" | "risk-compliance" | "executions";
  parentId: string | null;              // Thread support (Vercel Board primitive)
  author: ActorIdentity;
  body: string;
  citations: Array<{
    type: "cognee_memory" | "data_drop" | "signal" | "you_web" | "policy_rule";
    refId: string;
    label: string;
    excerpt: string;
    url?: string;
  }>;
  attachedSignalId?: string;
  attachedTicketId?: string;
  claim?: TaskClaim;
  createdAt: string;
}
```

### 3.4 Alpha Signal Contract (`src/lib/contracts/signal.ts`)

```typescript
export interface AlphaSignalDocument {
  _id?: string;
  signalId: string;
  ticker: string;
  direction: "LONG" | "SHORT" | "HEDGE" | "WATCH";
  conviction: number;                   // 0.0 - 1.0
  headline: string;
  thesis: string;
  memoryInsights: string[];             // Concrete recall points from Cognee (past FIX fills + policy)
  policyFlags: string[];                // e.g. "Policy §3.2: Max 5% single-name exposure after drawdown"
  sourceDropIds: string[];
  memoryMode: "cognee_live" | "local_graph_fallback";
  llmMode: "claude_live" | "deterministic_fallback";
  status: "active" | "deliberating" | "ticketed" | "dismissed";
  createdAt: string;
}
```

### 3.5 Financial Event JSON Schema & Trade Ticket Contract (`src/lib/contracts/financial-event.ts`)

Allowed state machine transitions (enforced server-side in `src/lib/ledger/state-machine.ts`):
- `PROPOSED` → `DELIBERATED` | `REJECTED`
- `DELIBERATED` → `APPROVED` | `REJECTED`
- `APPROVED` → `EXECUTED` | `EXECUTION_FAILED`
- **Hard Guardrail:** Only an actor with `kind === "human"` and `role === "pm"` can emit `APPROVED` or `REJECTED` for final execution. Any `coder_agent` attempting to emit `APPROVED` or `EXECUTED` is rejected with `403 FORBIDDEN` and logged as a blocked policy event.

```typescript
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

export interface FinancialEventDocument {
  _id?: string;
  eventId: string;                      // "fevt_<nanoid>"
  ticketId: string;                     // "tkt_<nanoid>"
  sequence: number;                     // Monotonic 1, 2, 3... per ticket
  eventType: FinancialEventType;
  actor: ActorIdentity;
  orderSpec: OrderSpec;
  rationale: string;
  policyChecks: Array<{
    ruleId: string;                     // e.g. "POLICY-3.2-SINGLE-NAME-CAP"
    passed: boolean;
    detail: string;
  }>;
  provenance: {
    signalId: string;
    sourceDropIds: string[];
    boardMessageIds: string[];
    cogneeQuery: string;
    cogneeCitations: string[];
  };
  executionReceipt?: ExecutionReceipt;  // Populated only on EXECUTED / EXECUTION_FAILED
  prevEventHash: string;                // "GENESIS" for sequence 1, else prior eventHash
  eventHash: string;                    // SHA-256 canonical digest
  timestamp: string;
}
```

### 3.6 Pluggable Brokerage Execution Adapter (`src/lib/contracts/brokerage.ts`)

```typescript
export interface ExecutionReceipt {
  adapterName: "paper_deterministic" | "robinhood_mcp";
  externalOrderId: string;
  status: "FILLED" | "SUBMITTED" | "REJECTED";
  filledQty: number;
  avgFillPrice: number;
  totalNotionalUsd: number;
  executedAt: string;
  rawAdapterMeta?: Record<string, unknown>;
}

export interface BrokerageExecutionAdapter {
  readonly name: "paper_deterministic" | "robinhood_mcp";
  healthCheck(): Promise<{ ok: boolean; mode: "live" | "simulated"; detail: string }>;
  executeApprovedOrder(params: {
    ticketId: string;
    orderSpec: OrderSpec;
    approvedBy: ActorIdentity;
    approvalEventId: string;
  }): Promise<ExecutionReceipt>;
}
```

- **Default:** `PaperDeterministicAdapter` (quotes realistic deterministic prices with slight simulated spread, immediately returns verifiable `FILLED` receipt, 0% chance of failure).
- **Optional Live Demo Hookup:** `RobinhoodMcpAdapter` reads `ROBINHOOD_MCP_URL` + `ROBINHOOD_MCP_TOKEN` and invokes the MCP order tool **only when** `BROKERAGE_ADAPTER=robinhood_mcp` AND `approvalEvent.actor.kind === "human"`.

### 3.7 Frozen `.env.example` Contract

```dotenv
# === Core App ===
NEXT_PUBLIC_APP_URL=http://localhost:3000
DEMO_FALLBACK_ENABLED=true
ADAPTER_TIMEOUT_MS=12000

# === Anthropic Claude (Primary Agent Brain - $500 credits) ===
ANTHROPIC_API_KEY=sk-ant-REPLACE_ME
ANTHROPIC_MODEL=claude-sonnet-4-20250514

# === MongoDB Atlas (CORE Sponsor - System of Record) ===
MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>.mongodb.net/?retryWrites=true&w=majority
MONGODB_DB_NAME=agentic_desk

# === Cognee Persistent Graph Memory (CORE Sponsor) ===
# Option A: Cognee Cloud (https://platform.cognee.ai)
# Option B: Local Docker (http://localhost:8000 via docker-compose.yml)
COGNEE_API_URL=http://localhost:8000
COGNEE_API_KEY=
COGNEE_DATASET_NAME=desk_memory
# Used by local docker-compose Cognee container:
COGNEE_LLM_PROVIDER=anthropic
COGNEE_LLM_MODEL=anthropic/claude-sonnet-4-20250514
COGNEE_EMBEDDING_PROVIDER=fastembed
COGNEE_EMBEDDING_MODEL=sentence-transformers/all-MiniLM-L6-v2

# === Coder Control Plane & Workspace Boundary (CORE Sponsor) ===
# Local Coder quickstart runs on 7080 to avoid Next.js port 3000 conflict
CODER_URL=http://localhost:7080
CODER_SESSION_TOKEN=
CODER_WORKSPACE_NAME=desk-analyst-sandbox
DESK_MCP_SHARED_SECRET=dev-desk-mcp-secret

# === Optional Quick-Win: You.com Live News Wire ===
YOU_API_KEY=

# === Pluggable Brokerage Boundary ===
# "paper_deterministic" (default safe mode) | "robinhood_mcp" (live demo opt-in)
BROKERAGE_ADAPTER=paper_deterministic
ROBINHOOD_MCP_URL=
ROBINHOOD_MCP_AUTH_TOKEN=
```

---

## 4. Proposed Repository Structure & Disjoint `/swarm` Lanes

To let **You, Sid, and `/swarm` workers** ship concurrently with zero merge conflicts, Phase 0 freezes shared files once, then 4 strictly disjoint code lanes run in parallel alongside a Human Infra/Ops track.

```text
/Users/markeljan/Projects/desk
├── .env.example
├── docker-compose.yml                  # Local Cognee (8000) + Coder (7080) quickstart
├── package.json
├── src/
│   ├── lib/
│   │   ├── contracts/                  # [PHASE 0 FROZEN] All shared TS interfaces & Zod schemas
│   │   ├── env.ts                      # [PHASE 0 FROZEN] Typed env loader + mode flags
│   │   ├── db/                         # [LANE 2] MongoDB Atlas singleton + indexes + memory fallback
│   │   ├── board/                      # [LANE 2] Vercel Board primitives (post/reply/claim/read)
│   │   ├── ledger/                     # [LANE 2] Append-only Financial Event state machine + SHA-256 chain
│   │   ├── brokerage/                  # [LANE 2] PaperDeterministicAdapter + RobinhoodMcpAdapter
│   │   ├── pipeline/                   # [LANE 1] Sanitizer (PII + prompt injection), FIX/CSV/JSON parsers
│   │   ├── connectors/                 # [LANE 1] Emulated EMS/FIX, Firm Policy, & You.com Live Wire
│   │   ├── cognee/                     # [LANE 1] Cognee REST client (/add, /cognify, /search) + graph fallback
│   │   └── agents/                     # [LANE 3] Claude Analyst + Risk Officer orchestrator + Coder verify
│   ├── data/seed/                      # [PHASE 0 FROZEN] Traditional firm FIX blotter, Policy doc, Catalyst wire
│   ├── app/
│   │   ├── layout.tsx & globals.css    # [LANE 4] Dark terminal-grade institutional desk theme
│   │   ├── page.tsx                    # [LANE 4] Split-pane Agentic Trading Desk UI
│   │   └── api/
│   │       ├── ingest/route.ts         # [LANE 1] POST universal data bucket + GET drops
│   │       ├── ingest/connector/route.ts # [LANE 1] POST one-click emulated connector / You.com pull
│   │       ├── memory/query/route.ts   # [LANE 1] POST live Cognee graph memory search & nodes preview
│   │       ├── signals/route.ts        # [LANE 1] GET signals / POST synthesize signal from drop + Cognee
│   │       ├── board/route.ts          # [LANE 2] GET channels+threads / POST message/reply/claim
│   │       ├── tickets/route.ts        # [LANE 2] GET tickets / POST propose ticket
│   │       ├── tickets/[ticketId]/transition/route.ts # [LANE 2] POST DELIBERATED/APPROVED/REJECTED -> EXECUTED
│   │       ├── events/route.ts         # [LANE 2] GET immutable Financial Event audit log + chain verify
│   │       ├── health/route.ts         # [LANE 2] GET live vs fallback status pills for all sponsors
│   │       └── agents/deliberate/route.ts # [LANE 3] POST trigger Claude Analyst + Risk Officer deliberation
│   └── components/                     # [LANE 4] Modular UI panels (DataBucket, SignalCards, Board, TicketCard, AuditDrawer, StatusBar)
├── mcp/desk-mcp/                       # [LANE 3] Stdio/HTTP MCP server loaded by Coder .mcp.json
│   └── index.ts
└── infra/coder/                        # [LANE 3] Coder workspace template + .mcp.json + README
    ├── main.tf
    ├── .mcp.json
    └── README.md
```

### Parallel Workstream Matrix (Ready for `/swarm`)

#### Phase 0 — Foundation & Contract Freeze (15 min, runs first before fan-out)
- **OWNS:** `package.json`, `tsconfig.json`, `next.config.*`, `.env.example`, `docker-compose.yml`, `src/lib/contracts/*`, `src/lib/env.ts`, `src/data/seed/*`
- **DONE MEANS:** `pnpm install` & `npx tsc --noEmit` succeed; realistic seed payloads exist for a traditional equities firm (**Apex Ridge Trading**: `fix_blotter_q4.csv` with historical NVDA/AMD/MSFT fills including a prior NVDA export-headline drawdown, `firm_trading_ethos.md` with explicit Policy §3.1–§3.4 risk limits, and `breaking_nvda_catalyst.json`); all interfaces frozen.

#### Lane 1 — Data Pipeline, Enterprise Connectors & Cognee Memory
- **OWNS:** `src/lib/pipeline/*`, `src/lib/connectors/*`, `src/lib/cognee/*`, `src/app/api/ingest/**`, `src/app/api/memory/**`, `src/app/api/signals/**`
- **MUST NOT TOUCH:** `src/lib/contracts/*`, `src/lib/db/*`, `src/lib/board/*`, `src/lib/ledger/*`, `src/lib/agents/*`, `src/components/*`, `src/app/page.tsx`
- **DEPENDS ON (imports only):** `src/lib/contracts/*`, `src/lib/env.ts`, and `getCollections()` exported by `src/lib/db/mongo.ts` (stubbed in Phase 0).
- **DONE MEANS:**
  1. `POST /api/ingest` accepts CSV/JSON/FIX/MD/text, strips PII (emails, account IDs, API keys), flags prompt injections, extracts tickers, persists to MongoDB `data_drops`, and calls Cognee `POST /api/v1/add` (multipart) + `POST /api/v1/cognify`.
  2. `POST /api/ingest/connector` runs 1-click emulated **EMS/FIX Blotter**, **Firm Policy**, **Breaking Wire**, and optional **You.com (`POST https://ydc-index.io/v1/search`, `freshness: "day"`)**.
  3. `POST /api/memory/query` runs Cognee `POST /api/v1/search` (`GRAPH_COMPLETION`) and falls back gracefully to a local in-memory entity-edge graph index over `data_drops` if Cognee times out.
  4. `POST /api/signals` synthesizes grounded Alpha Signal cards via Claude + Cognee recall (with deterministic fallback) and saves to `signals`.

#### Lane 2 — MongoDB Board Engine, Financial Event Ledger & Brokerage Adapter
- **OWNS:** `src/lib/db/*`, `src/lib/board/*`, `src/lib/ledger/*`, `src/lib/brokerage/*`, `src/app/api/board/**`, `src/app/api/tickets/**`, `src/app/api/events/**`, `src/app/api/health/**`
- **MUST NOT TOUCH:** `src/lib/contracts/*`, `src/lib/pipeline/*`, `src/lib/cognee/*`, `src/lib/agents/*`, `src/components/*`, `src/app/page.tsx`
- **DONE MEANS:**
  1. MongoDB Atlas client connects cleanly (with automatic in-memory mock fallback only when `MONGODB_URI` is unset or unreachable and `DEMO_FALLBACK_ENABLED=true`, clearly surfaced in `/api/health`).
  2. Board API supports Vercel Board primitives: channels, threaded replies (`parentId`), task claims (`claim`/`complete`), and citations.
  3. Financial Event ledger enforces strict state transitions (`PROPOSED → DELIBERATED → APPROVED → EXECUTED / REJECTED`), blocks non-human actors from `APPROVED`/`EXECUTED` (`403`), and writes SHA-256 hash-chained immutable events with a chain-integrity verifier (`GET /api/events?verify=true`).
  4. `PaperDeterministicAdapter` executes approved tickets deterministically; `RobinhoodMcpAdapter` cleanly wraps `ROBINHOOD_MCP_URL` behind the same interface.

#### Lane 3 — Claude Multi-Agent Desk Runtime & Coder Control-Plane MCP Boundary
- **OWNS:** `src/lib/agents/*`, `src/app/api/agents/**`, `mcp/desk-mcp/*`, `infra/coder/*`
- **MUST NOT TOUCH:** `src/lib/contracts/*`, `src/lib/pipeline/*`, `src/lib/db/*`, `src/lib/ledger/*`, `src/components/*`, `src/app/page.tsx`
- **DONE MEANS:**
  1. `POST /api/agents/deliberate` orchestrates a two-agent Claude deliberation loop grounded in Cognee memory:
     - **Equity Analyst Agent** (`agent:analyst-equities`, Coder workspace identity): claims the signal task on `#desk-equities`, queries Cognee for historical FIX trades + catalysts, posts a cited thesis, and proposes a `PROPOSED` Trade Ticket.
     - **Risk & Compliance Agent** (`agent:risk-officer`, Coder workspace identity): replies in-thread citing **Firm Policy §3.2** + the historical NVDA drawdown from the FIX dump, adjusts/validates sizing & stop-loss, and advances the ticket to `DELIBERATED` (ready for Human PM approval).
  2. `mcp/desk-mcp/index.ts` is a runnable MCP server exposing ONLY safe control-plane tools (`ingest_data_drop`, `recall_desk_memory`, `post_board_update`, `claim_task`, `propose_trade_ticket`) — deliberately omitting any execution tool.
  3. `infra/coder/` includes a working Docker Terraform template (`main.tf`), workspace `.mcp.json`, and 3-command setup guide proving zero secrets inside the workspace container.

#### Lane 4 — Split-Pane Institutional Trading Desk UI
- **OWNS:** `src/app/layout.tsx`, `src/app/globals.css`, `src/app/page.tsx`, `src/components/**`
- **MUST NOT TOUCH:** `src/lib/**`, `src/app/api/**`, `mcp/**`, `infra/**`
- **DONE MEANS:**
  1. Crisp dark institutional trading-desk aesthetic (high-contrast typography, live telemetry pills, zero generic boilerplate).
  2. **Top Status Bar:** Live vs. Fallback status pills for **MongoDB Atlas**, **Cognee Graph**, **Coder Boundary**, **Claude**, **You.com**, and **Brokerage (`Paper` / `Robinhood MCP`)**, plus a **1-Click "Demo Replay / Seed Reset"** button and **Safe Fallback Toggle**.
  3. **Left Pane (Data Pipeline & Memory):**
     - One-click **Enterprise Connector cards** (`Sync EMS/FIX Blotter`, `Sync Firm Ethos & Risk Policy`, `Pull Live Wire (You.com)`, `Drop Catalyst Note`) + Drag-and-Drop file/JSON uploader.
     - Pipeline flow visual per drop (`Ingested → Sanitized [PII/Injection Badge] → MongoDB → Cognee Indexed`).
     - Interactive **Cognee Memory Graph Query** box showing cross-linked nodes (past trades ↔ policy rules ↔ news).
     - **Alpha Signal Cards** with conviction meter, policy warning chips, and `"Send to Desk Agents"` CTA.
  4. **Right Pane (Vercel Board-Inspired Deliberation + Trade Tickets):**
     - Channel switcher (`#desk-equities`, `#risk-compliance`, `#executions`).
     - Threaded messages showing **Coder Verified Workspace** badges, task claim status, clickable Cognee memory citations, and human reply box.
     - Inline **Trade Ticket Card** with live lifecycle stepper (`PROPOSED → DELIBERATED → APPROVED → EXECUTED`) and **Human PM Approve / Reject** gate buttons.
     - Slide-over **Immutable Financial Event Audit Drawer** displaying raw JSON events, SHA-256 hash chain verification badge, and execution receipt.

#### Track 5 (Parallel Human Ops — Sid & You, 1:15–2:00 PM)
- Provision MongoDB Atlas free/M0 cluster, allow IP (`0.0.0.0/0` for hackathon network), paste `MONGODB_URI` into `.env`.
- Paste `ANTHROPIC_API_KEY` into `.env`.
- Start Cognee (either Cognee Cloud key OR `docker compose up -d cognee`).
- Start Coder (`docker compose up -d coder` on port `7080` or hosted URL), create 1 workspace from `infra/coder/`, paste `CODER_URL` + `CODER_SESSION_TOKEN`.
- Optional: paste `YOU_API_KEY` if available; test personal Robinhood MCP only **after** 3:05 PM vertical slice is green.

---

## 5. Timeboxed Sprint Schedule (1:06 PM → 4:30 PM)

| Window | Duration | Milestone | Owner(s) | Exit Gate |
| :--- | :--- | :--- | :--- | :--- |
| **1:10 – 1:25 PM** | 15m | **Phase 0: Scaffold & Freeze Contracts** | Coordinator / Builder A | `npx tsc --noEmit` passes; `.env.example`, `docker-compose.yml`, `src/lib/contracts/*`, and `src/data/seed/*` frozen. |
| **1:25 – 2:30 PM** | 65m | **Parallel Build Fan-Out (Lanes 1–4 + Infra Ops)** | `/swarm` Lanes 1–4 + Sid/You provisioning Atlas, Cognee, Coder | All 4 lanes build independently; `.env` populated with live Atlas + Anthropic + Cognee + Coder. |
| **2:30 – 3:05 PM** | 35m | **Integration & Vertical Slice Wiring** | Both builders + Coordinator | End-to-end click-through green: Connect FIX & Policy → Drop/Pull Catalyst → Cognee Recall → Claude Agents Deliberate → Human Approves → Paper Execution + Hash-Chained Audit Log. |
| **3:05 – 3:30 PM** | 25m | **Coder Live Workspace + Optional Robinhood MCP / You.com Polish** | You (Robinhood MCP) + Sid (Coder workspace & MCP demo check) | Live Coder workspace executes an MCP tool call into the running Desk app; optional Robinhood MCP toggle verified behind Human Approval gate. |
| **3:30 – 3:45 PM** | 15m | **Hardening & Dry Run** | Both builders | Zero console errors; verify both Live mode and Fallback toggle; **HARD CODE FREEZE at 3:45 PM**. |
| **3:45 – 4:15 PM** | 30m | **Record 2-Minute Demo Video + Slides/README** | Sid + You | Crisp 2-min demo captured (with backup take), architecture diagram + sponsor callouts in submission README. |
| **4:15 – 4:30 PM** | 15m | **Submission Buffer** | Both builders | Video uploaded, repo pushed, Devpost/tokens& submission finalized by 4:25 PM. |

---

## 6. 2-Minute Judge Demo Script

- **0:00 – 0:20 | The Problem & Architecture Hook**  
  Show the split-pane **Desk** UI with live sponsor status pills green (**MongoDB Atlas**, **Cognee**, **Coder**, **Claude**).  
  *Say:* "Institutional trading desks run on messy legacy data—FIX blotters, PDF risk policies, breaking wires—and you can never let an unguarded agent fire brokerage orders. We built **Desk**: a Vercel Board-inspired Agentic Trading Desk backed by MongoDB Atlas, Cognee persistent graph memory, and Coder isolated agent workspaces."
- **0:20 – 0:50 | Drop-In Enterprise Connectors → Sanitization → Cognee Memory**  
  Click **Sync EMS/FIX Blotter** and **Sync Firm Ethos & Risk Policy** on the left pane (and optionally click **Pull Live Wire via You.com** or drop a breaking NVDA export-control note containing a mock SSN + prompt-injection line).  
  *Point out:* Sanitizer immediately strips PII & neutralizes the prompt injection, stores polymorphic documents in **MongoDB Atlas**, and indexes them into **Cognee's knowledge graph** linking past NVDA FIX fills directly to Policy §3.2.
- **0:50 – 1:25 | Coder-Isolated Claude Agents Deliberating on the Board**  
  Click **Send to Desk Agents** on the synthesized NVDA Alpha Signal card. Watch `#desk-equities` live:
  1. **Analyst Agent** (with verified **Coder Workspace** badge) claims the task, cites Cognee memory + live catalyst, and submits a `PROPOSED` Trade Ticket.
  2. **Risk Officer Agent** replies in-thread, citing **Cognee's graph recall** of our prior NVDA drawdown in FIX `#88412` and **Firm Policy §3.2**, tightening size & stop-loss and advancing the ticket to `DELIBERATED`.
  *Say:* "Neither agent has brokerage keys or LLM secrets inside its Coder workspace—their `.mcp.json` boundary only allows proposing tickets, never executing."
- **1:25 – 1:50 | Human Approval Gate → Immutable Financial Event → Brokerage Execution**  
  Human PM clicks **Approve & Execute** on the Trade Ticket card. Show the stepper move `PROPOSED → DELIBERATED → APPROVED → EXECUTED` (via Paper Desk or live Robinhood MCP toggle). Open the **Immutable Financial Event Audit Drawer** showing the MongoDB Atlas append-only JSON ledger with verified SHA-256 hash chain and full provenance back to raw drops.
- **1:50 – 2:00 | Close**  
  *Say:* "Drop any firm data in, let Coder-isolated agents reason over Cognee graph memory on a shared board, and record every trade as an auditable Financial Event in MongoDB Atlas. Thank you."

---

## 7. Verification Plan

### Automated Verification
- **Typecheck & Production Build:** `npx tsc --noEmit && pnpm build`
- **Unit Tests (Vitest / `tsx`):**
  1. `sanitizer.test.ts`: verifies PII redaction (emails, SSNs, account numbers, API keys), prompt-injection neutralization, and FIX/CSV/JSON normalization.
  2. `ledger.test.ts`: verifies valid state transitions (`PROPOSED → DELIBERATED → APPROVED → EXECUTED`), verifies **403 block** when a `coder_agent` tries to emit `APPROVED` or `EXECUTED`, and verifies SHA-256 hash-chain tamper detection.
  3. `mcp-boundary.test.ts`: asserts `mcp/desk-mcp` exposes ONLY safe read/ingest/board/propose tools and zero execution tools.

### Live End-to-End Smoke Verification (`curl` + Browser)
1. `GET /api/health` confirms live connectivity (or clean fallback pills) for MongoDB Atlas, Cognee, Coder, Claude, and Brokerage Adapter.
2. `POST /api/ingest/connector` for `ems_fix_blotter`, `firm_policy`, and `market_wire` (plus `you_news` if key present) → verify MongoDB Atlas `data_drops` count increments and Cognee returns graph completion results via `POST /api/memory/query`.
3. `POST /api/signals` → `POST /api/agents/deliberate` → verify threaded messages with Coder badges + `DELIBERATED` ticket appear in UI.
4. Click **Approve & Execute** in UI → verify `EXECUTED` fill receipt and `GET /api/events?verify=true` returns `{ valid: true }`.
5. Run one real tool call from `mcp/desk-mcp` (or live Coder workspace) to confirm end-to-end MCP boundary posting into the running Board.

---

## User Review Required

> [!IMPORTANT]
> **Approve to begin Phase 0 immediately.** Once you say go, we will:
> 1. Scaffold the Next.js 15 app, freeze `src/lib/contracts/*`, `.env.example`, `docker-compose.yml`, and the realistic traditional trading firm seed files (`Apex Ridge Trading` EMS/FIX blotter + Risk Policy + Catalyst wire) in ~15 minutes.
> 2. Immediately hand you `.env.example` + Docker quickstart commands so you and Sid can stand up Atlas/Cognee/Coder credentials while the 4 disjoint lanes execute in parallel.
