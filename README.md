# Desk — Governed Agentic Trading Desk

> **Built for the tokens& Agentic Finance Hack**  
> An institutional, split-pane **Agentic Trading Desk** inspired by **Vercel Board** that turns raw, untrusted firm data (FIX blotters, written risk mandates, breaking market wires, and live news) into **sanitized MongoDB Atlas records**, **Cognee knowledge-graph memory**, **Coder-isolated Claude agent deliberation**, and **human-approved, SHA-256 hash-chained Financial Events**.

---

## Why Desk?

Traditional trading firms run on fragmented legacy artifacts—EMS/FIX execution blotters, Markdown/PDF risk mandates, and noisy market wires—while typical AI trading prototypes either wrap a chat box around an LLM or hand unguarded scripts direct brokerage keys.

**Desk** enforces real institutional separation of duties inside a single dark terminal-grade workbench:
1. **Left Pane — Universal Drop-In Pipeline & Graph Memory:** One-click connectors (**EMS/FIX Blotter**, **Firm Ethos & Risk Policy**, **Breaking Catalyst Note**, **You.com Live Wire**) plus a polymorphic drag-and-drop / streaming bucket (`POST /api/ingest`). Every drop is scrubbed for PII & prompt injections, stored polymorphically in **MongoDB Atlas**, indexed into **Cognee's Knowledge Graph**, and synthesized into grounded **Alpha Signal** cards.
2. **Right Pane — Human + Agent Deliberation Board:** Shared channels (`#desk-equities`, `#risk-compliance`, `#executions`), threaded discussions, task claim leases, and **Coder Verified Workspace** badges. Claude-powered **Equity Analyst** and **Risk & Compliance Officer** agents debate trades using **Cognee graph recall** (linking past FIX drawdowns directly to written risk rules).
3. **Formal Financial Event Ledger & Human Approval Gate:** Agents **never** hold brokerage keys and **cannot** approve or execute orders. Every trade proposal moves through an append-only, SHA-256 hash-chained state machine (`PROPOSED → DELIBERATED → APPROVED → EXECUTED / REJECTED`) in **MongoDB Atlas**. Any `coder_agent` attempting `APPROVED` or `EXECUTED` is rejected with `HTTP 403 FORBIDDEN_ACTOR`. Only an explicit **Human PM Approval** triggers the pluggable `BrokerageExecutionAdapter` (`PaperDeterministicAdapter` default; `RobinhoodMcpAdapter` strictly opt-in).

---

## Architecture

```mermaid
flowchart LR
  subgraph Sources["Untrusted Firm & Market Data"]
    FIX["EMS / FIX Blotter"]
    POL["Firm Ethos & Risk Policy"]
    DROP["Drag-Drop / Agent Stream"]
    YOU["You.com Live Wire\nPOST /v1/search"]
  end

  subgraph ControlPlane["Next.js 15 Control Plane (Desk)"]
    ING["POST /api/ingest\nPII + Prompt-Injection Firewall"]
    SIG["Signal Synthesizer\nClaude Opus 5.5 + Cognee Recall"]
    BOARD["Deliberation Board\nChannels, Threads, Task Claims"]
    LEDGER["Immutable Financial Event Ledger\nState Machine + SHA-256 Chain"]
    ADAPTER["Brokerage Execution Adapter\nPaper Desk (Default) / Robinhood MCP"]
  end

  subgraph Sponsors["Sponsor Infrastructure"]
    MONGO[("MongoDB Atlas\ndata_drops, signals, board_*,\ntrade_tickets, financial_events")]
    COGNEE[("Cognee Cloud / REST\n/add -> /cognify -> /search\nGRAPH_COMPLETION")]
    CODER["Coder Cloud Workspace\nZero Secrets on Disk\n5-Tool .mcp.json Boundary"]
  end

  FIX --> ING
  POL --> ING
  DROP --> ING
  YOU --> ING

  ING --> MONGO
  ING --> COGNEE
  COGNEE --> SIG
  SIG --> MONGO
  SIG --> BOARD

  CODER -->|"5 Safe MCP Tools Only\n(Zero Brokerage/LLM Keys)"| BOARD
  CODER -->|"Continuous Drop Ingest"| ING
  BOARD -->|"PROPOSED / DELIBERATED"| LEDGER
  LEDGER --> MONGO
  LEDGER -->|"Human PM APPROVED Gate\n(403 on coder_agent)"| ADAPTER
  ADAPTER -->|"EXECUTED Fill Receipt"| LEDGER
```

---

## Sponsor Integrations

| Sponsor | Role in Desk | Concrete Implementation |
| :--- | :--- | :--- |
| **Coder** *(Core)* | Isolated agent execution environment & strict MCP governance boundary | Trading agents operate inside a **Coder Cloud** workspace (`infra/coder/main.tf`, `infra/coder/.mcp.json`) that contains **zero brokerage, database, or LLM secrets** on disk or in environment variables. Agents communicate strictly through our stdio MCP server (`mcp/desk-mcp/index.ts`), which exposes **only 5 safe tools** (`ingest_data_drop`, `recall_desk_memory`, `post_board_update`, `claim_task`, `propose_trade_ticket`) and intentionally omits all approval/execution tools. The control plane verifies running Coder Cloud workspaces via `GET /api/v2/workspaces` (`src/lib/agents/coder-verify.ts`) and stamps every agent post with a **Coder Verified Workspace · Secrets Isolated** proof badge. |
| **Cognee** *(Core)* | Persistent cross-document Knowledge Graph + Vector memory | Every sanitized drop is indexed into **Cognee Cloud** via `POST /api/v1/add` (`multipart/form-data` with `X-Api-Key` + `X-Tenant-Id`) followed by `POST /api/v1/cognify`, and queried via `POST /api/v1/search` (`GRAPH_COMPLETION`) in `src/lib/cognee/client.ts`. Rather than simple keyword search, Cognee links the firm's historical **NVDA drawdown in `FIX #88412` (-6.4% / -$294,400)** directly to **Firm Policy §3.2** ($250k / 5% NAV cap + mandatory 3.5% stop-loss + `LIMIT` only) and breaking catalysts—with an automatic local entity-edge graph fallback (`src/lib/cognee/local-graph.ts`) if remote memory is unavailable. |
| **MongoDB Atlas** *(Core)* | Unified polymorphic system of record & immutable Financial Event ledger | Six indexed collections (`data_drops`, `signals`, `board_channels`, `board_messages`, `trade_tickets`, `financial_events`) managed via the official `mongodb` Node driver (`src/lib/db/mongo.ts`). Stores heterogeneous raw/sanitized firm documents alongside Vercel Board-style threaded discussions, atomic 15-minute task claim leases (`src/lib/board/service.ts`), materialized Trade Tickets, and an append-only SHA-256 hash-chained `financial_events` ledger (`src/lib/ledger/hash.ts`) verified live via `GET /api/events?verify=true`. |
| **Anthropic Claude** *(Core Brain)* | Grounded Alpha Signal synthesis & two-agent institutional deliberation | Uses `@anthropic-ai/sdk` (`claude-opus-5-5`) across two distinct workflows: (1) synthesizing structured directional **Alpha Signals** (`src/lib/pipeline/signal-service.ts`) grounded in Cognee recall, and (2) running the **Equity Analyst** and **Risk & Compliance Officer** deliberation loop (`src/lib/agents/deliberate.ts`) where the Analyst proposes a catalyst trade and the Risk Officer catches the Policy §3.2 violation tied to `FIX #88412`, resizing the order from 2,400 shares ($346,800) down to 1,600 shares ($231,200) with a mandatory $139.45 stop-loss before handing off to a human PM. |
| **You.com** *(Live Wire)* | Citation-backed real-time market catalyst ingestion | One-click **Pull Live Wire (You.com)** connector (`src/lib/connectors/you-wire.ts`) calling `POST https://ydc-index.io/v1/search` (`freshness: "day"`, `X-API-Key`). Normalizes live web citations directly through the exact same Sanitizer → MongoDB Atlas → Cognee pipeline, gracefully degrading if `YOU_API_KEY` is unset. |
| **Brokerage Boundary** *(Paper Default / Robinhood MCP Opt-In)* | Human-gated execution adapter | Strictly behind `BrokerageExecutionAdapter` (`src/lib/brokerage/`). Defaults safely to `PaperDeterministicAdapter` (instant deterministic fills with realistic spreads). `RobinhoodMcpAdapter` is opt-in only when `BROKERAGE_ADAPTER=robinhood_mcp`, `actor.kind === "human"`, `actor.role === "pm"`, and explicit PM confirmation are all satisfied. |

---

## Security & Governance Guardrails

- **Untrusted Data Sanitization (`src/lib/pipeline/sanitizer.ts`):** Redacts SSNs (`[REDACTED_SSN]`), emails (`[REDACTED_EMAIL]`), account IDs (`[REDACTED_ACCOUNT]`), and leaked API tokens (`[REDACTED_API_KEY]`), and neutralizes embedded adversarial prompt-injection instructions (`[NEUTRALIZED_PROMPT_INJECTION]`) before persistence or LLM ingestion.
- **Zero-Secret Coder Workspaces (`infra/coder/`, `mcp/desk-mcp/`):** Agent containers receive only `DESK_API_URL`, `DESK_MCP_SHARED_SECRET`, and `CODER_WORKSPACE_NAME`. No brokerage, database, or LLM credentials exist inside the workspace.
- **Strict Non-Human Approval Block (`src/lib/ledger/state-machine.ts` & `src/app/api/tickets/[ticketId]/transition/route.ts`):** Any `coder_agent` (or any request carrying `Coder-Workspace` / `X-Desk-MCP-Secret` headers) attempting to emit `APPROVED` or `EXECUTED` is rejected with `HTTP 403 FORBIDDEN_ACTOR` and logged as a compliance alert in `#risk-compliance`.
- **Tamper-Evident SHA-256 Ledger (`src/lib/ledger/hash.ts`):** Every Financial Event chains `prevEventHash` (`GENESIS` at sequence 1) to `eventHash = SHA-256(canonicalJson(event))`. Any mutation to quantity, price, rationale, or receipt breaks verification (`GET /api/events?verify=true`).

---

## Quickstart

### 1. Install & Configure Environment
```bash
pnpm install
cp .env.example .env
# Fill in ANTHROPIC_API_KEY, MONGODB_URI, COGNEE_API_URL, COGNEE_API_KEY,
# COGNEE_TENANT_ID, CODER_URL, CODER_SESSION_TOKEN, CODER_WORKSPACE_NAME,
# and optional YOU_API_KEY.
# Note: DEMO_FALLBACK_ENABLED=true lets every adapter degrade gracefully if unconfigured.
```

### 2. Run Locally
```bash
pnpm build
pnpm start
# If port 3000 is occupied locally (e.g., by Orca), run on port 3001:
pnpm exec next start -H 0.0.0.0 -p 3001
```
Open `http://localhost:3000` (or `http://localhost:3001`).

### 3. Connect a Zero-Secret Coder Cloud Workspace via MCP
Inside your Coder Cloud workspace (where `.env` is empty / zero secrets on disk):
1. From your host running Desk, optionally expose the Control Plane over an encrypted Coder reverse tunnel:
   ```bash
   coder ssh -R 3100:127.0.0.1:3001 <owner>/<workspace>
   ```
2. Configure `.mcp.json` inside the workspace (see [`infra/coder/.mcp.json`](infra/coder/.mcp.json)) pointing `DESK_API_URL` at the Control Plane (`http://127.0.0.1:3100`).
3. Run the MCP server (`pnpm mcp:desk` / `./node_modules/.bin/tsx mcp/desk-mcp/index.ts`) — agents can recall Cognee memory, ingest drops, post board updates, claim tasks, and propose tickets without ever touching credentials.

### 4. Optional Local Docker (Cognee + Coder)
```bash
docker compose up -d cognee coder
```
- Local Cognee runs on port `8000` configured with `LLM_PROVIDER=anthropic` and `EMBEDDING_PROVIDER=fastembed` (`sentence-transformers/all-MiniLM-L6-v2`).
- Local Coder runs on port `7080` (`CODER_HTTP_ADDRESS=0.0.0.0:7080`).

---

## Verification & Tests

```bash
# Typecheck
npx tsc --noEmit

# Full unit test suite (52/52 passing across 3 suites)
pnpm vitest run
# - tests/sanitizer.test.ts    (16 tests: PII redaction, injection neutralization, FIX/CSV/JSON parsing, Cognee & You.com)
# - tests/ledger.test.ts       (27 tests: state machine, 403 agent block, SHA-256 tamper detection, Paper & Robinhood guards)
# - tests/mcp-boundary.test.ts ( 9 tests: 5-tool MCP allowlist, zero-secret Terraform/.mcp.json check, deliberation loop)

# Production build
pnpm build
```

---

## Repository Layout

```text
├── src/
│   ├── app/
│   │   ├── page.tsx                              # Split-pane institutional trading desk UI
│   │   └── api/
│   │       ├── health/route.ts                   # Live vs. fallback telemetry for all sponsors
│   │       ├── ingest/route.ts                   # Universal polymorphic drop bucket (JSON + multipart)
│   │       ├── ingest/connector/route.ts         # 1-click EMS/FIX, Firm Policy, Catalyst, You.com connectors
│   │       ├── memory/query/route.ts             # Cognee GRAPH_COMPLETION + local entity-edge graph
│   │       ├── signals/route.ts                  # Claude + Cognee Alpha Signal synthesis
│   │       ├── agents/deliberate/route.ts        # Equity Analyst + Risk Officer deliberation loop
│   │       ├── agents/mcp/[...operation]/route.ts# Authenticated scoped Coder MCP ingress
│   │       ├── board/route.ts & board/reset/     # Vercel Board channels, threads, claims & seed reset
│   │       ├── tickets/ & tickets/[id]/transition# Trade Tickets & Human PM approval gate (403 on agent)
│   │       └── events/route.ts                   # Append-only Financial Events + ?verify=true SHA-256 audit
│   ├── components/                               # Modular dark terminal UI (TopStatusBar, DataPipelinePane,
│   │                                             #   DeliberationBoardPane, TradeTicketCard, AuditDrawer)
│   ├── data/seed/                                # Apex Ridge Trading FIX blotter, Risk Policy §3.1-§3.4, Catalyst
│   └── lib/
│       ├── contracts/                            # Frozen TypeScript interfaces & Zod schemas
│       ├── pipeline/                             # Sanitizer, FIX/CSV/JSON/MD parsers, ingest & signal services
│       ├── connectors/                           # Seed enterprise connectors & You.com live search wire
│       ├── cognee/                               # Cognee REST client (/add, /cognify, /search) + local graph
│       ├── db/                                   # MongoDB Atlas singleton + transparent memory fallback
│       ├── board/                                # Channels, threads & atomic task claim leases
│       ├── ledger/                               # Financial Event state machine & SHA-256 chain verifier
│       ├── brokerage/                            # PaperDeterministicAdapter & opt-in RobinhoodMcpAdapter
│       └── agents/                               # Claude multi-agent orchestrator & Coder workspace verification
├── mcp/desk-mcp/                                 # Runnable 5-tool stdio MCP server for Coder workspaces
├── infra/coder/                                  # Coder Terraform template (main.tf), .mcp.json & setup README
└── tests/                                        # Vitest unit suites (52 tests)
```
