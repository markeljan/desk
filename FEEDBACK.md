# Uniswap developer feedback (draft, not submitted)

Desk used the official v3 Base factory address to resolve the WETH/USDC 0.05% pool, then read `slot0`, `liquidity` and `observe([1800, 0])` at one canonical block hash. The public Base RPC served the contract reads without a Trading API key. A concrete captured example has spot 1362.20 and 30-minute reference 1359.59 USDC/WETH at Base block 66670249. That data changed a paper-review decision; it did not produce a swap.

The deployment table and pool data guide made the direct contract path easy to identify. A short reference example combining block-hash pinning, negative mean-tick floor rounding, USDC/WETH decimal direction, and honest handling of insufficient history would help teams build reproducible evidence. This entry did not use or test the Trading API.

Implementation: [pool reads](src/lib/agentic-markets/uniswap.ts), [oracle math](src/lib/agentic-markets/twap.ts), [paper policy](src/lib/agentic-markets/policy.ts), [captured receipt](docs/agentic-markets/evidence/stress.json), [judge guide](docs/agentic-markets/DEMO.md).
