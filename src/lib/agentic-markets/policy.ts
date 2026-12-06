import type { PoolEvidence } from "./uniswap";
const MAX_DEVIATION_BPS = 100n;
const cents = (price: string): bigint | null => {
  if (!/^[0-9]{1,9}(?:\.[0-9]{1,2})?$/.test(price)) return null;
  const [whole, fraction = ""] = price.split(".");
  const result = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  return result > 0n ? result : null;
};

export function evaluatePaperPrice(proposed: string, evidence: PoolEvidence | null, now = Date.now()) {
  const at = evidence ? Date.parse(evidence.blockTimestamp) : Number.NaN;
  if (!Number.isFinite(at) || at > now + 30_000 || now - at > 120_000) {
    return { kind: "blocked", message: "Load fresh Uniswap pool evidence before paper review." } as const;
  }
  const proposedCents = cents(proposed.trim());
  const observed = evidence && cents(evidence.spotUsdcPerWeth);
  if (!proposedCents || !observed) return { kind: "blocked", message: "Enter a positive USDC reference price with up to two decimals." } as const;
  const diff = proposedCents > observed ? proposedCents - observed : observed - proposedCents;
  const deviationBps = Number((diff * 10_000n + observed - 1n) / observed);
  return diff * 10_000n > observed * MAX_DEVIATION_BPS
    ? { kind: "escalate", message: "Outside the 1% policy band. Escalate to a human reviewer.", deviationBps } as const
    : { kind: "review", message: "Inside the 1% policy band. Eligible for human paper review only.", deviationBps } as const;
}
