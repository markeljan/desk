# Wave 2 audit · December 5, 2026

**The paper workflow passed. Full live acceptance failed on the audited revision.** Both the HTTP and browser walkthroughs filled a paper ticket after PM approval. The browser recorded 308 successful requests, zero console errors, and a verified four-event ledger. This checkpoint records [the tested commit](https://github.com/markeljan/desk/commit/0e24c961ca5f56c7d8ee2e387f1ba8764af60d8d). [A subsequent implementation commit](https://github.com/markeljan/desk/commit/170e75070804c49deaeed8868221d1bf8edca36a) changed the transition boundary, Claude output budgets and Coder verification after these measurements.

| Gate | Observed result |
|---|---|
| Typecheck, unit tests, production build | All exited 0. Vitest ran all 52 tests across the sanitizer (16), ledger (27) and MCP boundary (9) suites. All three test files matched their introducing commits. |
| Ingestion and memory | Atlas stored all four connector outputs. The seeded catalyst showed four PII redactions and three neutralized injection flags. Cognee returned a live answer about the NVDA drawdown with eight nodes and ten edges in the API result. Two HTTP ingestion calls used local indexing fallback. All three seeded browser syncs displayed successful Cognee indexing. |
| Analyst and risk review | A ticker-only signal selected the newest You.com article and returned `WATCH`. Deliberation rejected it with HTTP 422. Selecting the seeded catalyst produced `LONG`. The risk reply cited FIX #88412 and Policy §3.2 and reduced the $346,800 proposal to $231,200 with a $139.45 stop. |
| Human approval and ledger | Both `APPROVED` and `EXECUTED` requests declaring a Coder actor received HTTP 403, leaving two events on the ticket. Human PM approval filled 1,600 NVDA shares at $144.50 on the paper adapter. Both independently created tickets verified through all four events. |
| MCP | The local stdio server listed exactly five advisory tools. A board post to the root origin appeared in an independent API readback. The scoped ingress rejected the public development secret with HTTP 401 and accepted a read-only recall using a matched, temporary secret and workspace name. |
| Browser | The 1440 × 900 Orca walkthrough captured 307 HTTP 200 responses and one HTTP 201. No favicon errors occurred. Orca held the loopback sockets on port 3000, so the walkthrough ran on 3001. All temporary Desk servers were stopped. |

## Limits of the live demonstration

- **PM identity.** The audited transition handler trusted the actor in the request body. The role check blocked declared Coder actors, but the application did not authenticate the human PM. [Audited handler](https://github.com/markeljan/desk/blob/0e24c961ca5f56c7d8ee2e387f1ba8764af60d8d/src/app/api/tickets/%5BticketId%5D/transition/route.ts#L17-L28)
- **Claude.** A direct model call succeeded, while signal synthesis and deliberation reported deterministic fallback. A representative analyst call used all 260 output tokens on thinking and returned zero text. The 700-token signal diagnostic ended with incomplete JSON. [Recorded provider results](evidence.json)
- **Coder.** The initial health probe reached Coder and displayed simulated workspace proof. After a configuration reload, the control plane authenticated and its health pill became live. The running workspace used the `tech-stack-builder` template, while the audited verifier required `desk-analyst-sandbox`. Both agent proofs remained simulated. The stdio calls originated on the audit machine. [Audited verifier](https://github.com/markeljan/desk/blob/0e24c961ca5f56c7d8ee2e387f1ba8764af60d8d/src/lib/agents/coder-verify.ts#L45-L79)

## Browser evidence

| Stage | Capture |
|---|---|
| Initial desk | [Status bar and empty board](01-initial-desk.png) |
| Ingestion and memory | [Synced pipeline and graph recall](02-pipeline-graph.png) |
| Deliberation | [Ticket and PM gate](03-deliberated-ticket.png) · [Agent thread and source citations](03a-thread-citations.png) |
| Execution | [Verified audit drawer and raw JSON](04-executed-audit.png) · [Paper fill receipt](04a-executed-receipt.png) |

The [machine-readable evidence](evidence.json) includes the HTTP results, MCP tool list, provider diagnostics, browser capture counts, paper receipts and hashes for both event chains.
