# Desk: Agentic Markets continuity branch

Baseline: Desk was built for the December 5 Agentic Finance Hack and already had the UI, paper order flow, and audit ledger. This branch adds the separately reviewable Uniswap feature at `/agentic-markets`, linked from `/app`. Disclose the baseline and confirm cross-event eligibility before submitting.

**New work:** Desk reads the Uniswap v3 WETH/USDC 0.05% pool from Base mainnet. The official factory resolves the pool; pool address, block, spot and active liquidity are sourced at the same block. A paper-only evaluator compares an entered price against the observation. A deviation over 1% escalates for human review; missing/stale evidence blocks review. Spot is not a quote, depth estimate, oracle, or approval. There is no signer, ledger mutation, deployment transaction, swap, or brokerage connection.

## Judge walkthrough

1. Run `pnpm install --frozen-lockfile` and `pnpm dev`. Open `/agentic-markets` and load fresh evidence; show the linked block and pool. The public Base RPC may be rate-limited. On failure the page shows no invented price.
2. Use the observed price to show an eligible paper review, then enter a price at least 2% away to show escalation. Neither creates a ticket or executes a trade.
3. Show the exact dependency on Uniswap, the source timestamps, and the difference from the prior finance-hack build. `pnpm test` covers the eligibility logic and mocked provider cases. The [event](https://ethglobal.com/events/agenticmarkets/prizes) requires Uniswap feedback documentation and a separate feedback form; the form has not been submitted.

Sources: [Uniswap v3 Base deployments](https://developers.uniswap.org/docs/protocols/v3/deployments/v3-base-deployments), [Uniswap pool data](https://developers.uniswap.org/docs/sdks/v3/guides/pool-data), [Base network information](https://docs.base.org/base-chain/network-information).

## ENS reference evidence

The same page resolves a public ENS record at a pinned Ethereum mainnet block using viem's Universal Resolver. The default `ens.eth` is a public example, not a Desk reviewer or agent. An operator can configure `DESK_REVIEWER_ENS_NAME` and `DESK_REVIEWER_ENS_EXPECTED_ADDRESS` as non-secret settings to compare a resolver result with a separately established public reference. It does not grant any application permissions, prove wallet control, or authorize payment. Offchain/CCIP resolution is disabled here; upstream failure is shown honestly. This is not an ENS prize submission: no Desk agent ENS name was registered. [ENS developer documentation](https://docs.ens.domains/ensv2/tutorial-app-developers/).
