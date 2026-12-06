import { encodeFunctionResult } from "viem";
import { OBSERVE, observeAbi, meanTick, meanTickUsdc } from "../src/lib/agentic-markets/twap";
import { createPaperReceipt, verifyPaperReceipt } from "../src/lib/agentic-markets/receipt";
import { describe, expect, it, vi } from "vitest";
import { evaluatePaperPrice } from "../src/lib/agentic-markets/policy";
import { FACTORY, formatSpotUsdc, readUniswapEvidence } from "../src/lib/agentic-markets/uniswap";

const now = 1_796_518_200_000;
const placeholderPool = "0x" + "a".repeat(40);
const word = (hex: string) => hex.padStart(64, "0");
const block = "0x9ff";
const blockHash = "0x" + "c".repeat(64);
function fakeRpc(chain = "0x2105", timestamp = now, pool = placeholderPool, useOracle = true) {
  return vi.fn(async (method: string, params: unknown[]) => {
    if (method === "eth_chainId") return chain;
    if (method === "eth_getBlockByNumber") return { number: block, hash: blockHash, timestamp: `0x${(timestamp / 1_000).toString(16)}` };
    expect(method).toBe("eth_call");
    expect(params[1]).toEqual({ blockHash, requireCanonical: true });
    const { to, data } = params[0] as { to: string; data: string };
    if (to === FACTORY) { expect(data.slice(0, 10)).toBe("0x1698ee82"); return `0x${word(pool.slice(2))}`; }
    expect(to).toBe(placeholderPool);
    if (data === "0x3850c7bd") return `0x${word((1n << 80n).toString(16))}${"0".repeat(64 * 6)}`;
    if (data === "0x1a686502") return `0x${word("89")}`;
    if (data === OBSERVE && useOracle) return encodeFunctionResult({
      abi: observeAbi, result: [[-100n, -367_200_100n], [0n, 1n]],
    });
    throw new Error("unexpected or unavailable selector");
  });
}

describe("read-only Uniswap evidence", () => {
  it("derives fixed-point price and pins all three calls to the same verified Base block", async () => {
    const rpc = fakeRpc();
    const evidence = await readUniswapEvidence(rpc, now);
    expect(evidence).toMatchObject({ chainId: 8453, source: "Uniswap v3", pair: "WETH/USDC", feeBps: 5, pool: placeholderPool, blockNumber: "2559", blockHash, activeLiquidity: "137", twap: { windowSeconds: 1800, meanTick: -204000 } });
    expect(rpc).toHaveBeenCalledTimes(6);
    expect(formatSpotUsdc(1n << 96n)).toBe("1000000000000.00");
  });
  it("fails closed on wrong chain, stale block and absent pool", async () => {
    await expect(readUniswapEvidence(fakeRpc("0x1"), now)).rejects.toThrow("Unexpected chain");
    await expect(readUniswapEvidence(fakeRpc("0x2105", now - 121_000), now)).rejects.toThrow("Stale");
    await expect(readUniswapEvidence(fakeRpc("0x2105", now, `0x${"0".repeat(40)}`), now)).rejects.toThrow("pool not available");
    expect(() => formatSpotUsdc(0n)).toThrow();
  });
  it("permits an advisory review at the exact threshold and escalates beyond it", async () => {
    const evidence = { ...(await readUniswapEvidence(fakeRpc(), now)), spotUsdcPerWeth: "2000.00", twap: { windowSeconds: 1800 as const, meanTick: -200000, usdcPerWeth: "2000.00" } };
    expect(evaluatePaperPrice("2020.00", evidence, now)).toMatchObject({ kind: "review", deviationBps: 100 });
    expect(evaluatePaperPrice("2020.01", evidence, now)).toMatchObject({ kind: "escalate", deviationBps: 101 });
    expect(evaluatePaperPrice("1979.99", evidence, now).kind).toBe("escalate");
    expect(evaluatePaperPrice("1e3", evidence, now).kind).toBe("blocked");
    expect(evaluatePaperPrice("2000", evidence, now + 121_000).kind).toBe("blocked");
    expect(evaluatePaperPrice("2000", null, now).kind).toBe("blocked");
  });
});

describe("observable risk and replay", () => {
  it("uses oracle floor rounding for negative fractional ticks", () => {
    expect(meanTick(0n, -1801n)).toBe(-2);
    expect(meanTick(0n, 1801n)).toBe(1);
    expect(meanTick(0n, -1800n)).toBe(-1);
    expect(meanTickUsdc(0)).toBe("1000000000000.00");
    expect(meanTickUsdc(-204000)).toBe("1383.04");
  });

  it("blocks when the oracle is unavailable even with a spot price", async () => {
    const evidence = await readUniswapEvidence(fakeRpc("0x2105", now, placeholderPool, false), now);
    expect(evidence.twap).toBeNull();
    expect(evaluatePaperPrice("2000.00", evidence, now)).toMatchObject({ code: "ORACLE_UNAVAILABLE" });
  });

  it("escalates market divergence even when the proposal fits the TWAP", async () => {
    const evidence = { ...(await readUniswapEvidence(fakeRpc(), now)), spotUsdcPerWeth: "2030.00",
      twap: { windowSeconds: 1800 as const, meanTick: -200000, usdcPerWeth: "2000.00" } };
    expect(evaluatePaperPrice("2000.00", evidence, now)).toMatchObject({ code: "MARKET_DIVERGENCE", marketDeviationBps: 150, deviationBps: 0 });
  });

  it("round-trips the chain evidence and rejects a modified receipt", async () => {
    const evidence = await readUniswapEvidence(fakeRpc(), now, block);
    const receipt = await createPaperReceipt("1000.00", evidence, now);
    expect((await verifyPaperReceipt(receipt)).evidence?.blockHash).toBe(blockHash);
    const changed = structuredClone(receipt);
    changed.payload.proposedUsdcPerWeth = "1001.00";
    await expect(verifyPaperReceipt(changed)).rejects.toThrow("checksum");
    await expect(readUniswapEvidence(fakeRpc(), now, "0xa00")).rejects.toThrow("Unexpected block");
  });
});
