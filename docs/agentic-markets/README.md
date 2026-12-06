# Desk at Agentic Markets: explainable paper risk review

The baseline at [4874b8e](https://github.com/markeljan/desk/commit/4874b8eec0cd05f63869b514bf904a038ef48a3a) is from the December 5 Agentic Finance Hack. It already had the paper order flow, provider adapters and audit ledger. This extension adds the isolated market-evidence page at `/agentic-markets`, linked from `/app`. It does not modify the existing approval boundary or execute trades. Disclose the overlapping dates and confirm Continuity eligibility before proceeding.

## Reproduce

```sh
pnpm install --frozen-lockfile
pnpm dev
# Open http://localhost:3000/agentic-markets
```

Choose **Load recorded example** for offline replay or **Load Uniswap evidence** for a fresh RPC read. At the live block, the Base factory identifies the fixed WETH/USDC 0.05% pool. `slot0()`, `liquidity()`, and `observe([1800, 0])` all use its exact canonical block hash. The 30-minute reference is derived from the time-weighted tick, with USDC/WETH decimal adjustment. A same-pool spot divergence or proposed-price deviation over 100 bps escalates; missing or stale evidence blocks. Neither path approves nor submits an order.

```sh
pnpm test
pnpm typecheck
pnpm build
node --import tsx scripts/agentic-markets/verify.ts docs/agentic-markets/evidence/within-band.json
node --import tsx scripts/agentic-markets/verify.ts docs/agentic-markets/evidence/stress.json --chain
```

The first verifier requires no network. `--chain` independently re-reads the pinned Base block and compares it with the receipt. A public RPC might not retain the history; the verifier reports failure rather than accepting unverifiable data. A checksum detects a changed payload against the supplied digest, but does not prove who produced it or prevent someone from generating a new digest.

## Sources

- [Official Uniswap v3 Base addresses](https://developers.uniswap.org/docs/protocols/v3/deployments/v3-base-deployments) · [Price oracle guide](https://developers.uniswap.org/docs/sdks/v3/guides/price-oracle)
- [Factory and pool read code](../../src/lib/agentic-markets/uniswap.ts) · [TWAP math](../../src/lib/agentic-markets/twap.ts) · [Risk policy](../../src/lib/agentic-markets/policy.ts) · [Receipt](../../src/lib/agentic-markets/receipt.ts)
- [Demo script](DEMO.md) · [Winner research](WINNER-RESEARCH.md) · [Submission packet](SUBMISSION.md) · [AI disclosure](AI-USAGE.md) · [Draft Uniswap feedback](../../FEEDBACK.md)

The optional ENS lookup resolves a public name at an Ethereum mainnet block. The default `ens.eth` is a public example. For a separately established reference, set non-secret `DESK_REVIEWER_ENS_NAME` and `DESK_REVIEWER_ENS_EXPECTED_ADDRESS`. This is not PM authentication; no Desk agent name was registered and no ENS prize qualification is claimed. [ENS developer docs](https://docs.ens.domains/ensv2/tutorial-app-developers/)
