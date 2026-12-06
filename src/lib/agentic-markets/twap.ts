import { decodeFunctionResult, encodeFunctionData } from "viem";

export const TWAP_SECONDS = 1_800;
const SCALE = 10n ** 60n;
const MAX_TICK = 887_272;
export const observeAbi = [{
  type: "function", name: "observe", stateMutability: "view",
  inputs: [{ name: "secondsAgos", type: "uint32[]" }],
  outputs: [{ name: "tickCumulatives", type: "int56[]" }, { name: "secondsPerLiquidityCumulativeX128s", type: "uint160[]" }],
}] as const;
export const OBSERVE = encodeFunctionData({ abi: observeAbi, args: [[TWAP_SECONDS, 0]] });

export function meanTick(start: bigint, end: bigint): number {
  const period = BigInt(TWAP_SECONDS);
  const delta = end - start;
  // BigInt truncates toward zero; the oracle tick rounds toward negative infinity.
  const tick = delta / period - (delta < 0n && delta % period !== 0n ? 1n : 0n);
  if (tick < -MAX_TICK || tick > MAX_TICK) throw new Error("Invalid mean tick");
  return Number(tick);
}

export function decimalCents(cents: bigint): string {
  return `${cents / 100n}.${(cents % 100n).toString().padStart(2, "0")}`;
}

export function meanTickUsdc(tick: number): string {
  if (!Number.isInteger(tick) || Math.abs(tick) > MAX_TICK) throw new Error("Invalid mean tick");
  let n = Math.abs(tick);
  let base = SCALE * 10_001n / 10_000n;
  let ratio = SCALE;
  while (n > 0) {
    if (n % 2) ratio = ratio * base / SCALE;
    n = Math.floor(n / 2);
    if (n) base = base * base / SCALE;
  }
  if (tick < 0) ratio = SCALE * SCALE / ratio;
  // USDC has 6 decimals and WETH 18. Convert token1/token0 into USDC cents.
  return decimalCents(ratio * 10n ** 14n / SCALE);
}

export function decodeTwap(data: unknown) {
  if (typeof data !== "string" || data.length > 1024 || !/^0x[\da-f]+$/i.test(data)) throw new Error("Malformed oracle observation");
  const [ticks, liquidity] = decodeFunctionResult({ abi: observeAbi, data: data as `0x${string}` });
  if (ticks.length !== 2 || liquidity.length !== 2) throw new Error("Incomplete oracle window");
  const tick = meanTick(ticks[0], ticks[1]);
  return { windowSeconds: TWAP_SECONDS, meanTick: tick, usdcPerWeth: meanTickUsdc(tick) };
}
