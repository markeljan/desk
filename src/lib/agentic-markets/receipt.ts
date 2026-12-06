import { z } from "zod";
import { evaluatePaperPrice, PAPER_POLICY_VERSION } from "./policy";
import type { PoolEvidence } from "./uniswap";

const priceSchema = z.string().regex(/^\d{1,32}\.\d{2}$/);
const evidenceSchema = z.object({
  source: z.literal("Uniswap v3"), chainId: z.literal(8453), pair: z.literal("WETH/USDC"), feeBps: z.literal(5),
  pool: z.string().regex(/^0x[\da-f]{40}$/), blockHash: z.string().regex(/^0x[\da-f]{64}$/),
  blockNumber: z.string().regex(/^\d{1,16}$/), blockTimestamp: z.string().datetime(),
  spotUsdcPerWeth: priceSchema, activeLiquidity: z.string().regex(/^\d{1,40}$/),
  twap: z.object({
    windowSeconds: z.literal(1_800), meanTick: z.number().int().min(-887272).max(887272), usdcPerWeth: priceSchema,
  }).strict().nullable(),
}).strict();

const resultSchema = z.object({
  kind: z.enum(["blocked", "escalate", "review"]), code: z.string().max(60), message: z.string().max(250),
  deviationBps: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional(),
  marketDeviationBps: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional(),
}).strict();

const modes = ["live", "historical-replay", "missing-data-rehearsal"] as const;
export type EvidenceMode = typeof modes[number];
const payloadSchema = z.object({
  schema: z.literal("desk-paper-receipt-v1"), policy: z.literal(PAPER_POLICY_VERSION),
  evaluatedAt: z.string().datetime(), mode: z.enum(modes),
  proposedUsdcPerWeth: z.string().max(32),
  evidence: evidenceSchema.nullable(), decision: resultSchema,
}).strict();

const receiptSchema = z.object({
  payload: payloadSchema, sha256: z.string().regex(/^[\da-f]{64}$/),
}).strict();

type Payload = z.infer<typeof payloadSchema>;
export type PaperReceipt = z.infer<typeof receiptSchema>;

function canonical(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return "{" + Object.keys(record).sort().map(key => JSON.stringify(key) + ":" + canonical(record[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}

async function checksum(payload: Payload) {
  const bytes = new TextEncoder().encode(canonical(payload));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function createPaperReceipt(price: string, evidence: PoolEvidence | null, now = Date.now(), mode: EvidenceMode = "live"): Promise<PaperReceipt> {
  const proposed = price.trim();
  const payload = payloadSchema.parse({
    schema: "desk-paper-receipt-v1", policy: PAPER_POLICY_VERSION, evaluatedAt: new Date(now).toISOString(), mode,
    proposedUsdcPerWeth: proposed, evidence, decision: evaluatePaperPrice(proposed, evidence, now),
  });
  return { payload, sha256: await checksum(payload) };
}

export async function verifyPaperReceipt(input: unknown) {
  const receipt = receiptSchema.parse(input);
  if (await checksum(receipt.payload) !== receipt.sha256) throw new Error("Receipt checksum does not match");
  const { evidence, evaluatedAt, proposedUsdcPerWeth, decision } = receipt.payload;
  const recomputed = evaluatePaperPrice(proposedUsdcPerWeth, evidence, Date.parse(evaluatedAt));
  if (canonical(recomputed) !== canonical(decision)) throw new Error("Recorded policy outcome does not reproduce");
  return receipt.payload;
}

export function samePoolEvidence(left: PoolEvidence, right: PoolEvidence): boolean {
  return canonical(left) === canonical(right);
}
