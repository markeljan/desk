import { decodeTwap, decimalCents, OBSERVE } from "./twap";

// Fixed-chain, fixed-pair market evidence. This module has no signer or write methods.
export const BASE_CHAIN_ID = 8453;
export const FACTORY = "0x33128a8fC17869897dcE68Ed026d694621f6FDfD";
const WETH = "0x4200000000000000000000000000000000000006";
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const FEE = 500;
const word = (value: string) => value.replace(/^0x/, "").toLowerCase().padStart(64, "0");
const GET_POOL = `0x1698ee82${word(WETH)}${word(USDC)}${word(FEE.toString(16))}`;
const SLOT0 = "0x3850c7bd";
const LIQUIDITY = "0x1a686502";
const Q192 = 1n << 192n;
const hex = (value: unknown): value is string => typeof value === "string" && /^0x[0-9a-f]+$/i.test(value);
const abiWord = (value: unknown) => {
  if (!hex(value) || value.length < 66 || (value.length - 2) % 64 !== 0) throw new Error("Malformed pool response");
  return value.slice(2, 66);
};

export interface PoolEvidence {
  source: "Uniswap v3";
  chainId: 8453;
  pair: "WETH/USDC";
  feeBps: 5;
  pool: string;
  blockNumber: string;
  blockHash: string;
  blockTimestamp: string;
  spotUsdcPerWeth: string;
  activeLiquidity: string;
  twap: ReturnType<typeof decodeTwap> | null;
}

export function formatSpotUsdc(sqrtPriceX96: bigint): string {
  if (sqrtPriceX96 <= 0n || sqrtPriceX96 >= (1n << 160n)) throw new Error("Invalid square-root price");
  // token0 = 18-decimal WETH; token1 = 6-decimal USDC. Keep arithmetic in fixed point.
  const cents = (sqrtPriceX96 * sqrtPriceX96 * 10n ** 14n) / Q192;
  return decimalCents(cents);
}

export type ReadRpc = (method: "eth_chainId" | "eth_getBlockByNumber" | "eth_call", params: unknown[]) => Promise<unknown>;
export async function readUniswapEvidence(rpc: ReadRpc, now = Date.now(), requestedBlock = "latest"): Promise<PoolEvidence> {
  const [chain, block] = await Promise.all([rpc("eth_chainId", []), rpc("eth_getBlockByNumber", [requestedBlock, false])]);
  if (!hex(chain) || BigInt(chain) !== BigInt(BASE_CHAIN_ID)) throw new Error("Unexpected chain");
  if (!block || typeof block !== "object") throw new Error("Missing chain block");
  const { number, timestamp, hash } = block as Record<string, unknown>;
  if (!hex(number) || !hex(timestamp) || !hex(hash) || hash.length !== 66) throw new Error("Malformed chain block");
  if (requestedBlock !== "latest" && BigInt(number) !== BigInt(requestedBlock)) throw new Error("Unexpected block");
  const at = Number(BigInt(timestamp)) * 1_000;
  if (!Number.isFinite(at) || at <= 0 || at > now + 30_000 || now - at > 120_000) {
    throw new Error("Stale or invalid chain block");
  }
  const call = (to: string, data: string) => rpc("eth_call", [{ to, data }, { blockHash: hash, requireCanonical: true }]);
  const poolWord = abiWord(await call(FACTORY, GET_POOL));
  if (!/^0{24}/.test(poolWord) || /^0+$/.test(poolWord)) throw new Error("Verified pool not available");
  const pool = `0x${poolWord.slice(24).toLowerCase()}`;
  const [slot, liquidity, twap] = await Promise.all([
    call(pool, SLOT0), call(pool, LIQUIDITY),
    call(pool, OBSERVE).then(decodeTwap).catch(() => null),
  ]);
  const activeLiquidity = BigInt(`0x${abiWord(liquidity)}`);
  if (activeLiquidity <= 0n || activeLiquidity >= (1n << 128n)) throw new Error("No valid active liquidity");
  return {
    source: "Uniswap v3", chainId: BASE_CHAIN_ID, pair: "WETH/USDC", feeBps: 5,
    pool, blockHash: hash.toLowerCase(), blockNumber: BigInt(number).toString(), blockTimestamp: new Date(at).toISOString(),
    spotUsdcPerWeth: formatSpotUsdc(BigInt(`0x${abiWord(slot)}`)), activeLiquidity: activeLiquidity.toString(), twap,
  };
}
