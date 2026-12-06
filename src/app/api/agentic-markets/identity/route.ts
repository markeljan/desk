import { NextResponse } from "next/server";
import { createPublicClient, http } from "viem";
import { mainnet } from "viem/chains";
import { addressMatch, demoEnsName, type EnsEvidence } from "@/lib/agentic-markets/identity";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const headers = { "Cache-Control": "no-store" };

// No user-supplied names, RPCs or gateways. CCIP reads are intentionally disabled.
const client = createPublicClient({
  chain: mainnet,
  ccipRead: false,
  transport: http("https://ethereum-rpc.publicnode.com", {
    timeout: 5_000, retryCount: 0, fetchOptions: { cache: "no-store" },
  }),
});
let cached: { until: number; value: EnsEvidence } | undefined;
let inFlight: Promise<EnsEvidence> | undefined;
let retryAt = 0;

async function resolveIdentity(): Promise<EnsEvidence> {
  const name = demoEnsName(process.env.DESK_REVIEWER_ENS_NAME);
  const [chainId, block] = await Promise.all([client.getChainId(), client.getBlock({ blockTag: "latest" })]);
  if (chainId !== 1 || block.number === null) throw new Error("Invalid mainnet block");
  const secondsAgo = Date.now() / 1_000 - Number(block.timestamp);
  if (secondsAgo < -30 || secondsAgo > 120) throw new Error("Stale or invalid ENS block");
  const address = await client.getEnsAddress({ name, blockNumber: block.number, strict: true });
  return {
    name, chainId, blockNumber: block.number.toString(),
    blockTimestamp: new Date(Number(block.timestamp) * 1_000).toISOString(),
    address: address && !/^0x0{40}$/i.test(address) ? address : null,
    state: addressMatch(address, process.env.DESK_REVIEWER_ENS_EXPECTED_ADDRESS),
  };
}

export async function GET() {
  try {
    if (cached && cached.until > Date.now()) return NextResponse.json({ evidence: cached.value }, { headers });
    if (!inFlight) {
      if (retryAt > Date.now()) throw new Error("Resolver temporarily unavailable");
      inFlight = resolveIdentity().then(value => {
        cached = { value, until: Math.min(Date.now() + 15_000, Date.parse(value.blockTimestamp) + 120_000) };
        return value;
      }).catch((error: unknown) => { retryAt = Date.now() + 10_000; throw error; })
        .finally(() => { inFlight = undefined; });
    }
    return NextResponse.json({ evidence: await inFlight }, { headers });
  } catch {
    return NextResponse.json({ error: "ENS evidence is unavailable. This grants no review or approval authority." }, { status: 503, headers });
  }
}
