import { NextResponse } from "next/server";
import { readUniswapEvidence, type PoolEvidence } from "@/lib/agentic-markets/uniswap";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };
let cache: { until: number; value: PoolEvidence } | undefined;
let current: Promise<PoolEvidence> | undefined;
let retryAt = 0;

async function load() {
  if (cache && cache.until > Date.now()) return cache.value;
  if (current) return current;
  if (retryAt > Date.now()) throw new Error("RPC temporarily unavailable");
  const signal = AbortSignal.timeout(5_000);
  const start = Date.now();
  current = readUniswapEvidence(async (method, params) => {
    const response = await fetch("https://mainnet.base.org", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal, cache: "no-store",
    });
    if (!response.ok) throw new Error("RPC unavailable");
    const body = await response.json();
    if (body.error || !("result" in body)) throw new Error("RPC result unavailable");
    return body.result as unknown;
  }, start).then((value) => {
    cache = { value, until: Math.min(Date.now() + 15_000, Date.parse(value.blockTimestamp) + 120_000) };
    return value;
  }).catch((error: unknown) => {
    retryAt = Date.now() + 10_000;
    throw error;
  }).finally(() => { current = undefined; });
  return current;
}

export async function GET() {
  try {
    return NextResponse.json({ evidence: await load() }, { headers });
  } catch {
    return NextResponse.json({ error: "Base market evidence is unavailable. Paper review is blocked." }, { status: 503, headers });
  }
}
