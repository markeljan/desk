import { readFile, stat } from "node:fs/promises";
import { readUniswapEvidence } from "../../src/lib/agentic-markets/uniswap";
import { samePoolEvidence, verifyPaperReceipt } from "../../src/lib/agentic-markets/receipt";

async function main() {
  const file = process.argv[2];
  const mode = process.argv[3];
  if (!file || (mode && mode !== "--chain")) throw new Error("Usage: pnpm exec tsx scripts/agentic-markets/verify.ts RECEIPT.json [--chain]");
  const info = await stat(file);
  if (!info.isFile() || info.size > 10_000) throw new Error("Expected a receipt file smaller than 10 KB");
  const payload = await verifyPaperReceipt(JSON.parse(await readFile(file, "utf8")));
  console.log(`Checksum matches; decision reproduced: ${payload.decision.code}.`);
  if (!mode) return;
  if (!payload.evidence) {
    console.log("No chain evidence was attached. Nothing onchain to confirm.");
    return;
  }
  const result = await readUniswapEvidence(async (method, params) => {
    const response = await fetch("https://mainnet.base.org", {
      method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(8_000),
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    if (!response.ok) throw new Error("Public Base RPC unavailable");
    const json = await response.json();
    if (json.error || !("result" in json)) throw new Error("Historical result unavailable");
    return json.result as unknown;
  }, Date.parse(payload.evaluatedAt), `0x${BigInt(payload.evidence.blockNumber).toString(16)}`);
  if (!result.twap) throw new Error("The provider could not reproduce the historical oracle window");
  if (!samePoolEvidence(payload.evidence, result)) throw new Error("Chain evidence did not match the receipt");
  console.log(`Base block ${result.blockNumber} and its pool observations matched the receipt. No transaction sent.`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Unable to verify receipt");
  process.exitCode = 1;
});
