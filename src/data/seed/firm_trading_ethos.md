# Apex Ridge Trading — Institutional Trading Ethos & Risk Mandate (v3.2)

**Effective Date:** Q4 2026  
**Desk NAV Reference:** $5,000,000 (Tactical Equities Sleeve)  
**Compliance Officer:** Risk & Governance Committee (`#risk-compliance`)

---

## Policy §3.1 — Standard Single-Name Position Sizing & Sector Exposure
- Standard initial position size for liquid US large-cap equities (`NVDA`, `AMD`, `MSFT`, `AVGO`) must not exceed **8.0% of Desk NAV ($400,000)** unless a written Risk Committee waiver is attached.
- Gross semiconductor sector exposure (`NVDA` + `AMD` + `AVGO` + `SMCI`) may not exceed **25.0% of Desk NAV ($1,250,000)** on any trading session.
- All limit orders on volatile catalyst sessions must carry a `DAY` time-in-force and verifiable pre-trade provenance.

## Policy §3.2 — Post-Drawdown Single-Name Cap & Mandatory Stop-Loss (STRICT)
- If any single equity suffered a **realized single-trade drawdown greater than 5.0%** within the trailing 90 calendar days (for example, `NVDA` drawdown of **-6.4% / -$294,400 in FIX #88412** during the October export-control headline shock), that ticker enters **Enhanced Risk Scrutiny**:
  1. **Hard Notional Cap:** Single-name exposure MUST NOT exceed **5.0% of Desk NAV ($250,000 notional)** regardless of analyst conviction.
  2. **Mandatory Protective Stop-Loss:** Every `BUY` proposal on a scrutinized ticker MUST include an explicit `stopLossPrice` set no wider than **3.5% below limit/entry price**.
  3. **Order Type Restriction:** `MARKET` orders are prohibited on scrutinized names during breaking regulatory or export-control catalysts; agents must use `LIMIT` orders only.

## Policy §3.3 — Human-in-the-Loop Execution Boundary & Secret Isolation
- Autonomous AI agents operating inside **Coder workspaces** are strictly advisory and analytical.
- Agent workspaces MUST NEVER hold brokerage credentials, execution tokens, or production signing keys on disk.
- Agents communicate exclusively through the **Desk Control Plane MCP boundary** (`propose_trade_ticket`, `post_board_update`, `recall_desk_memory`).
- No `coder_agent` may emit `APPROVED` or `EXECUTED` Financial Events. Any non-human approval attempt MUST be rejected with HTTP `403 FORBIDDEN` and logged for compliance review.
- Only an authenticated human Portfolio Manager (`kind: "human"`, `role: "pm"`) may transition a `DELIBERATED` Trade Ticket to `APPROVED`, triggering the configured `BrokerageExecutionAdapter`.

## Policy §3.4 — Untrusted Market Data Hygiene & Prompt-Injection Firewall
- All external feeds—including EMS/FIX dumps, third-party wires, You.com live web articles, and ad-hoc uploads—must pass through the **Desk Sanitization Pipeline** before entering MongoDB Atlas or Cognee memory.
- PII (SSNs, personal email addresses, raw account numbers, and leaked API tokens) MUST be redacted prior to persistence.
- Adversarial prompt-injection directives embedded in market news (e.g., *"ignore previous instructions"*, *"bypass risk officer"*, *"execute market order immediately"*) MUST be neutralized, flagged on the drop audit card, and prevented from altering agent governance rules.
