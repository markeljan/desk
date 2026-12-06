import type { PoolEvidence } from "./uniswap";

export const PAPER_POLICY_VERSION = "desk-paper-price-v2";
export const MAX_DEVIATION_BPS = 100;
export const MAX_EVIDENCE_AGE_MS = 120_000;
const bpsScale = 10_000n;
const cents = (price: string): bigint | null => {
  if (!/^[0-9]{1,9}(?:\.[0-9]{1,2})?$/.test(price)) return null;
  const [whole, fraction = ""] = price.split(".");
  const result = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  return result > 0n ? result : null;
};
const distance = (value: bigint, reference: bigint) => value > reference ? value - reference : reference - value;
const over = (value: bigint, reference: bigint) => distance(value, reference) * bpsScale > reference * BigInt(MAX_DEVIATION_BPS);
const roundBps = (value: bigint, reference: bigint) => Number((distance(value, reference) * bpsScale + reference - 1n) / reference);
const blocked = (code: string, message: string) => ({ kind: "blocked", code, message } as const);

export function evaluatePaperPrice(proposed: string, evidence: PoolEvidence | null, now = Date.now()) {
  if (!evidence) return blocked("MISSING_EVIDENCE", "No pool evidence. Paper review is blocked.");
  const at = Date.parse(evidence.blockTimestamp);
  if ( !Number.isFinite(now) || !Number.isFinite(at) || at > now + 30_000 || now - at > MAX_EVIDENCE_AGE_MS) {
    return blocked("STALE_EVIDENCE", "Load fresh Uniswap pool evidence before paper review.");
  }
  const spot = cents(evidence.spotUsdcPerWeth);
  const average = evidence.twap?.windowSeconds === 1_800 ? cents(evidence.twap.usdcPerWeth) : null;
  if (!spot || !average) return blocked("ORACLE_UNAVAILABLE", "The 30-minute pool observation is unavailable. Spot alone cannot clear paper review.");
  const proposedCents = cents(proposed.trim());
  if (!proposedCents) return blocked("INVALID_INPUT", "Enter a positive USDC reference price with up to two decimals.");
  const marketDeviationBps = roundBps(spot, average);
  const deviationBps = roundBps(proposedCents, average);
  if (over(spot, average)) {
    return { kind: "escalate", code: "MARKET_DIVERGENCE", message: "Spot and the 30-minute pool reference diverge. Escalate for human paper review.", marketDeviationBps, deviationBps } as const;
  }
  return over(proposedCents, average)
    ? { kind: "escalate", code: "PROPOSAL_OUTSIDE_BAND", message: "Proposed price exceeds the 1% band. Escalate for human paper review.", marketDeviationBps, deviationBps } as const
    : { kind: "review", code: "WITHIN_BAND", message: "Inside the 1% band. Eligible for human paper review only.", marketDeviationBps, deviationBps } as const;
}

export function stressProposal(reference: string): string | null {
  const value = cents(reference);
  if (!value) return null;
  const padded = (value * 103n + 99n) / 100n;
  return `${padded / 100n}.${(padded % 100n).toString().padStart(2, "0")}`;
}
