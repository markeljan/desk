# AGENTS.md — Desk (Governed Agentic Trading Desk)

## Mission
Deliver a live-demoable institutional split-pane Agentic Trading Desk (`Next.js 15` App Router, TypeScript, Tailwind CSS) integrating **MongoDB Atlas**, **Cognee Persistent Graph Memory**, **Anthropic Claude Multi-Agent Deliberation**, **Coder Isolated Workspace + MCP Boundary**, optional **You.com Live Wire**, and a human-gated pluggable **Brokerage Execution Adapter** (`PaperDeterministicAdapter` default, `RobinhoodMcpAdapter` opt-in).

## Port Map
- `3000`: Next.js 15 Control Plane App (`pnpm dev` / `pnpm start`)
- `8000`: Optional local Cognee Docker (`docker compose up -d cognee`), or Cognee Cloud (`COGNEE_API_URL` + `COGNEE_API_KEY` + `COGNEE_TENANT_ID`)
- `7080`: Optional local Coder Docker (`docker compose up -d coder`), or Coder Cloud (`CODER_URL=https://coder.c1.workshop.cdr.dev`)

## Exact Build & Test Commands
- Typecheck: `npx tsc --noEmit`
- Unit tests (all): `pnpm vitest run`
- Lane 1 test: `pnpm vitest run tests/sanitizer.test.ts`
- Lane 2 test: `pnpm vitest run tests/ledger.test.ts`
- Lane 3 test: `pnpm vitest run tests/mcp-boundary.test.ts`
- Production build (Coordinator / Wave 2 ONLY — do NOT run concurrently from Wave 1 lanes): `pnpm build`

## Git checkpoints
- At each completed milestone, commit your task's changes on its working branch and push that branch to GitHub so progress is visible during development. Verify the pushed commit on the remote.

## Frozen Phase 0 Files (DO NOT MODIFY IN WAVE 1)
- `package.json`, `pnpm-lock.yaml`, `tsconfig.json`, `next.config.ts`, `tailwind.config.ts`, `postcss.config.mjs`, `vitest.config.ts`
- `.env.example`, `docker-compose.yml`, `AGENTS.md`
- `src/lib/contracts/*` (`board.ts`, `ingest.ts`, `signal.ts`, `brokerage.ts`, `financial-event.ts`, `db.ts`, `api.ts`, `index.ts`)
- `src/lib/env.ts`
- `src/data/seed/*` (`fix_blotter_q4.csv`, `firm_trading_ethos.md`, `breaking_nvda_catalyst.json`)

## Shared DB Export Contract (`src/lib/db/mongo.ts`)
Lane 2 owns `src/lib/db/*` and MUST preserve these exact exports used by Lane 1 and Lane 3:
- `getCollections(): Promise<DeskCollections>`
- `getDbMode(): Promise<{ mode: StorageMode; detail: string; latencyMs?: number }>`
- `resetCollectionsForDemo(): Promise<void>`

## API Contract (Shared Across Lanes 1–4)
- `GET /api/health` -> `HealthResponse` (Lane 2)
- `GET /api/ingest` -> `{ drops: SanitizedDropDocument[], total: number, storageMode: StorageMode }` (Lane 1)
- `POST /api/ingest` -> accepts JSON `IngestRequest` OR `multipart/form-data` (`file`, `sourceType`, `sourceName`), returns `{ drop: SanitizedDropDocument, deduplicated?: boolean }` (Lane 1)
- `POST /api/ingest/connector` -> accepts `ConnectorIngestRequest`, returns `ConnectorIngestResponse` (Lane 1)
- `POST /api/memory/query` -> accepts `MemoryQueryRequest`, returns `MemoryQueryResponse` (Lane 1)
- `GET /api/signals` -> `{ signals: AlphaSignalDocument[] }` (Lane 1)
- `POST /api/signals` -> accepts `SignalCreateRequestSchema`, returns `{ signal: AlphaSignalDocument }` (Lane 1)
- `GET /api/board` (`?channel=desk-equities`) -> `BoardGetResponse` (Lane 2)
- `POST /api/board` -> accepts `BoardPostRequest`, returns `BoardPostResponse` (Lane 2)
- `POST /api/board/reset` -> clears/resets demo state cleanly, returns `{ ok: true, storageMode: StorageMode }` (Lane 2)
- `GET /api/tickets` -> `TicketsGetResponse` (Lane 2)
- `POST /api/tickets` -> accepts `ProposeTicketRequestSchema`, returns `TicketActionResponse` (Lane 2)
- `POST /api/tickets/[ticketId]/transition` -> accepts `TransitionTicketRequestSchema`, returns `TicketActionResponse` (or HTTP `403` `{ error, code: "FORBIDDEN_ACTOR" }` when a `coder_agent` attempts `APPROVED` or `EXECUTED`) (Lane 2)
- `GET /api/events` (`?ticketId=...&verify=true`) -> `EventsGetResponse` (Lane 2)
- `POST /api/agents/deliberate` -> accepts `DeliberateRequest`, returns `DeliberateResponse` (Lane 3)

## Disjoint Wave 1 Lane Ownership
- **Lane 1 (`lane1-pipeline`)**:
  - OWNS: `src/lib/pipeline/*`, `src/lib/connectors/*`, `src/lib/cognee/*`, `src/app/api/ingest/**`, `src/app/api/memory/**`, `src/app/api/signals/**`, `tests/sanitizer.test.ts`
  - MUST NOT TOUCH: `package.json`, `src/lib/contracts/*`, `src/lib/db/*`, `src/lib/board/*`, `src/lib/ledger/*`, `src/lib/agents/*`, `src/components/*`, `src/app/page.tsx`
- **Lane 2 (`lane2-ledger`)**:
  - OWNS: `src/lib/db/*`, `src/lib/board/*`, `src/lib/ledger/*`, `src/lib/brokerage/*`, `src/app/api/board/**`, `src/app/api/tickets/**`, `src/app/api/events/**`, `src/app/api/health/**`, `tests/ledger.test.ts`
  - MUST NOT TOUCH: `package.json`, `src/lib/contracts/*`, `src/lib/pipeline/*`, `src/lib/cognee/*`, `src/lib/agents/*`, `src/components/*`, `src/app/page.tsx`
- **Lane 3 (`lane3-agents-coder`)**:
  - OWNS: `src/lib/agents/*`, `src/app/api/agents/**`, `mcp/desk-mcp/*`, `infra/coder/*`, `tests/mcp-boundary.test.ts`
  - MUST NOT TOUCH: `package.json`, `src/lib/contracts/*`, `src/lib/pipeline/*`, `src/lib/db/*`, `src/lib/ledger/*`, `src/components/*`, `src/app/page.tsx`
- **Lane 4 (`lane4-ui`)**:
  - OWNS: `src/app/layout.tsx`, `src/app/globals.css`, `src/app/page.tsx`, `src/components/**`
  - MUST NOT TOUCH: `package.json`, `src/lib/**`, `src/app/api/**`, `mcp/**`, `infra/**`

## Hard Guardrails
- Cognee Cloud requires BOTH `X-Api-Key` and `X-Tenant-Id` headers when `COGNEE_TENANT_ID` is set; `POST /api/v1/add` MUST use `multipart/form-data` (FormData), while `/api/v1/cognify` and `/api/v1/search` use JSON. Always handle trailing-slash redirects cleanly.
- Never leak secrets into client components, Coder workspaces, or git commits.
- Never allow `coder_agent` to emit `APPROVED` or `EXECUTED` Financial Events (enforce HTTP `403`).
- Keep `BROKERAGE_ADAPTER=paper_deterministic` by default; `RobinhoodMcpAdapter` may only fire when `BROKERAGE_ADAPTER=robinhood_mcp` AND `approvedBy.kind === "human"`.
- Never delete, skip, or weaken test assertions.
