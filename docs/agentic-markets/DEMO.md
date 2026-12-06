# Desk’s Agentic Markets walkthrough (2:35 target)

**0:00–0:22 — One reviewer’s problem.** “Why did the agent’s idea go to a human? Desk records the market evidence and the decision so the answer can be independently replayed.” Name the original Finance Hack baseline and show the separate extension.

**0:22–0:58 — Show the dependency.** Open `/agentic-markets`. Load live Uniswap evidence or the labeled historical example. Show Base, the v3 WETH/USDC 0.05% pool, block hash, spot and 30-minute pool reference in USDC per WETH. They are from the same pool, not two independent oracles.

**0:58–1:37 — Three outcomes, one policy.** Use the pool reference, then click **Stress proposal +3%**. Show that the same source changes the decision from within band to human escalation. Click **Rehearse missing evidence** and show that the system blocks review. If the live market is already outside the band, use the historical example to show all three clearly.

**1:37–2:15 — Independent replay.** Download a paper decision receipt. On terminal, run:
```sh
NODE_USE_ENV_PROXY=1 node --import tsx scripts/agentic-markets/verify.ts docs/agentic-markets/evidence/stress.json --chain
```
The check recomputes the policy and independently reads the pinned Base block. A changed field rejects against its existing checksum. This is not a wallet signature, attested identity, execution, or an approval to place a trade.

**2:15–2:35 — Limits and next step.** Explain why a missing or stale reference never silently becomes spot. Only show ENS as an optional public reference, not an agent identity or prize claim. End with the before/after diff and source links.

The captured sample uses Base block `66670249` at `2026-12-06T02:33:45Z`, spot `1362.20` and 30-minute reference `1359.59 USDC/WETH`. These are observations, not fill receipts. The recording must be 2–4 minutes, with voice narration, 720p or better, no music, and viewable by judges without access requests.
