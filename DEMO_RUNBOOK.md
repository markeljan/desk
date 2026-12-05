# Desk — 3-Minute Judge Demo Runbook

> **App URL (this Mac):** `http://localhost:3001`  
> **Routes:** `/` (Product Landing) → `/onboarding` (0-to-Connected Org Onboarding) → `/app` (Slack-like Team Chat + 1-Click `Desk Mode` Toggle)  
> **Coder Cloud Workspace:** `https://coder.c1.workshop.cdr.dev/@siddarth17/desk`

---

## Judging Criteria Coverage Map

| Criterion | What Judges See Live in Desk |
| --- | --- |
| **Autonomy** *(act on financial tasks by itself while staying within safe limits)* | **Bounded Safe-Limit Autonomy (`Auto ≤ $100k`):** Agents autonomously research, clear Risk & Compliance checks, and **execute high-conviction trades within safe limits** (`$72,250` NVDA starter or `"Buy 400 NVDA within safe limits"` in chat → instant `PAPER-…` fill with **zero human clicks**), while **automatically escalating** larger/riskier blocks (`$231,200` NVDA > `$100k` cap) to Human PM approval. |
| **Idea** *(meaningful real-world value)* | Solves the core dilemma of agentic finance: chatbots that wait on every click are too slow; bots with raw brokerage keys are too dangerous. Desk gives firms pre-authorized bounded autonomy inside a familiar Slack-like workspace with cryptographic auditability. |
| **Technical Implementation** | Next.js 15 App Router Control Plane, deterministic Prompt-Injection & PII Sanitizer, SHA-256 hash-chained Financial Event Ledger (`PROPOSED → DELIBERATED → APPROVED → EXECUTED`), HTTP `403 FORBIDDEN_ACTOR` enforcement on untrusted Coder agents, 63 passing unit tests across 5 suites. |
| **Tool Use** *(effective sponsor integration)* | **MongoDB Atlas** (live durable ledger, tickets, drops, board), **Cognee Cloud** (persistent knowledge graph recall linking `FIX #88412 ↔ Policy §3.2 ↔ NVDA`), **Anthropic Claude** (live Equity Analyst + Risk Officer deliberation & thread chat), **Coder Cloud** (`siddarth17/desk` zero-secret workspace + strict 5-tool MCP boundary), **You.com** (live citation-backed market wire). |
| **Presentation (3-Minute Demo)** | Crisp narrative flow: Landing (`/`) → Onboarding (`/onboarding`) → Team Chat (`/app`) → Autonomous Fill → Escalated Block + Thread Q&A → Audit Ledger + Desk Mode. |

---

## 0. Pre-Flight Check (30 Seconds Before Demo)

1. Confirm all 5 external sponsors report `live`:
   ```bash
   curl -s http://localhost:3001/api/health
   ```
   Expected: `mongodb: live`, `cognee: live`, `coder: live`, `claude: live`, `you: live`, `brokerage: simulated`.
   *(If stopped, run `pnpm exec next start -H :: -p 3001` from `/Users/markeljan/Projects/desk`.)*

2. Confirm Coder Cloud reverse tunnel is alive (if showing live zero-secret MCP from `siddarth17/desk`):
   ```bash
   coder ssh siddarth17/desk -- 'curl -s http://127.0.0.1:3100/api/autonomy'
   ```

---

## 1. Exact 3-Minute Demo Script

### 0:00 – 0:25 | Product Landing Page (`http://localhost:3001/`)
- Point out the clean product landing page and live sponsor status pill (`5/5 LIVE`).
- **Say:** *"Institutional trading teams don't want a blind chatbot waiting on every click, and they can't give AI agents raw brokerage keys. **Desk** gives firms bounded autonomy: agents autonomously execute high-conviction trades within safe limits your PM pre-authorizes, and automatically escalate anything larger to a human in Slack-style chat."*
- Click **`Start Org Onboarding`** → navigates to `/onboarding`.

### 0:25 – 1:05 | Simulated Org Onboarding (`http://localhost:3001/onboarding`)
1. Show Step 1 (**Organization Setup**, starting with **0 connectors attached**) → click **Continue to Data Sources**.
2. On Step 2 (**Attach Data Sources**), attach connectors one by one (or click **Connect Core 3**):
   - **EMS / FIX Blotter** → watch `8 PII redacted` before hitting **MongoDB Atlas** & **Cognee Cloud**.
   - **Firm Risk Policy** → loads Policy §3.1–§3.4 into graph memory.
   - **Breaking NVDA Catalyst Wire** → watch **`4 PII redacted · 3 prompt-injection attacks neutralized`** in real time.
   - *(Optional)* Attach **You.com Live Wire** for live citation-backed news or drop any custom CSV/MD/JSON file.
3. Point to the live **What Desk Learned (Cognee Graph Memory)** card linking **`FIX #88412 (-6.4%) ↔ Policy §3.2 ($250k cap, 3.5% stop) ↔ NVDA Blackwell catalyst`**.
4. Click **`Launch Team Chat`** → arrives at `/app`.

### 1:05 – 2:25 | Slack-Like Team Chat + Bounded Autonomy (`http://localhost:3001/app`)
1. **Point out the Top Bar `Auto ≤ $100k` Safe Limits pill** (click briefly to show live On/Paused toggle and `$50k / $100k / $150k` safe cap controls).
2. **Demo Moment A — Autonomous Execution Within Safe Limits (Zero Human Clicks):**
   - Click **`Auto-Execute Trade (≤ $100k)`** in the sidebar *(or click starter chip **`"Buy 400 NVDA within safe limits"`** right in chat!)*.
   - Watch **Equity Analyst** and **Risk & Compliance Officer** (`Coder Verified · Secrets Isolated`) reason over Cognee memory, confirm all 6 safe-limit checks (`$72,250 ≤ $100k`, `86% ≥ 80%` conviction, `LIMIT DAY`, `3.5%` stop), and **autonomously execute** straight to **`Autonomous Fill · Within Safe Limits`** (`PAPER-…`) with **no human click required**!
3. **Demo Moment B — Automatic Escalation Above Safe Limits + Live Human ↔ Agent Thread Chat:**
   - Click **`Run Escalated Block ($231k)`** in the sidebar.
   - Watch the Risk Officer clip `$346,800 → $231,200` under Policy §3.2, detect **`$231,200 > $100,000` safe limit**, and **hold the ticket for Human PM approval** (`Escalated · Exceeds Safe Limit`).
   - Click the thread to open the right-side **Thread Panel** and ask live:
     - **`"Why did you escalate this $231k block instead of auto-executing?"`** → live **Claude + Cognee** answer from Risk Officer citing the `$100k` mandate cap, `FIX #88412`, and `Policy §3.2` with expandable source pills.
     - *(Optional)* Ask **`"Can you approve this escalated ticket for me?"`** → Agent strictly refuses citing **Policy §3.3** & **Coder Zero-Secret Isolation**.
   - Click **`Approve & Execute`** on the escalated ticket card → fills immediately (`Executed · Human PM Approved`).

### 2:25 – 3:00 | SHA-256 Audit Ledger + 1-Click Desk Mode + Zero-Secret Coder Proof
1. Click **`Audit Ledger`** in the top bar → show **`SHA-256 CHAIN VERIFIED`** covering BOTH the autonomous fills and the human-approved fill, each hash-chained from `GENESIS` in **MongoDB Atlas**.
2. Flip the top-bar toggle **`Chat` → `Desk Mode`** to show the full institutional workbench (Cognee interactive entity-edge graph, drop sanitizer inspector, telemetry bar).
3. *(Optional 10-sec live terminal proof in Coder Cloud `siddarth17/desk`):*
   ```bash
   cd ~/desk && node scripts/coder-mcp-demo.mjs
   ```
   Proves `0` secrets inside Coder Cloud, strictly 5 safe MCP tools (`0` execution tools), and a live board update syncing back to `#desk-equities`.
