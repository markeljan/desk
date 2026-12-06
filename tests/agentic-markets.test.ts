import { describe, expect, it, vi } from "vitest";
import { evaluatePaperPrice } from "../src/lib/agentic-markets/policy";
import { FACTORY, formatSpotUsdc, readUniswapEvidence } from "../src/lib/agentic-markets/uniswap";

const now = 1_796_518_200_000;
const placeholderPool = "0x" + "a".repeat(40);
const word = (hex: string) => hex.padStart(64, "0");
const block = "0x9ff";
function fakeRpc(chain = "0x2105", timestamp = now, pool = placeholderPool) {
  return vi.fn(async (method: string, params: unknown[]) => {
    if (method === "eth_chainId") return chain;
    if (method === "eth_getBlockByNumber") return { number: block, timestamp: `0x${(timestamp / 1_000).toString(16)}` };
    expect(method).toBe("eth_call");
    expect(params[1]).toBe(block);
    const { to, data } = params[0] as { to: string; data: string };
    if (to === FACTORY) { expect(data.slice(0, 10)).toBe("0x1698ee82"); return `0x${word(pool.slice(2))}`; }
    expect(to).toBe(placeholderPool);
    if (data === "0x3850c7bd") return `0x${word((1n << 80n).toString(16))}${"0".repeat(64 * 6)}`;
    if (data === "0x1a686502") return `0x${word("89")}`;
    throw new Error("unexpected selector");
  });
}

describe("read-only Uniswap evidence", () => {
  it("derives fixed-point price and pins all three calls to the same verified Base block", async () => {
    const rpc = fakeRpc();
    const evidence = await readUniswapEvidence(rpc, now);
    expect(evidence).toMatchObject({ chainId: 8453, source: "Uniswap v3", pair: "WETH/USDC", feeBps: 5, pool: placeholderPool, blockNumber: "2559", activeLiquidity: "137" });
    expect(rpc).toHaveBeenCalledTimes(5);
    expect(formatSpotUsdc(1n << 96n)).toBe("1000000000000.00");
  });
  it("fails closed on wrong chain, stale block and absent pool", async () => {
    await expect(readUniswapEvidence(fakeRpc("0x1"), now)).rejects.toThrow("Unexpected chain");
    await expect(readUniswapEvidence(fakeRpc("0x2105", now - 121_000), now)).rejects.toThrow("Stale");
    await expect(readUniswapEvidence(fakeRpc("0x2105", now, `0x${"0".repeat(40)}`), now)).rejects.toThrow("pool not available");
    expect(() => formatSpotUsdc(0n)).toThrow();
  });
  it("permits an advisory review at the exact threshold and escalates beyond it", async () => {
    const evidence = { ...(await readUniswapEvidence(fakeRpc(), now)), spotUsdcPerWeth: "2000.00" };
    expect(evaluatePaperPrice("2020.00", evidence, now)).toMatchObject({ kind: "review", deviationBps: 100 });
    expect(evaluatePaperPrice("2020.01", evidence, now)).toMatchObject({ kind: "escalate", deviationBps: 101 });
    expect(evaluatePaperPrice("1979.99", evidence, now).kind).toBe("escalate");
    expect(evaluatePaperPrice("1e3", evidence, now).kind).toBe("blocked");
    expect(evaluatePaperPrice("2000", evidence, now + 121_000).kind).toBe("blocked");
    expect(evaluatePaperPrice("2000", null, now).kind).toBe("blocked");
  });
});
