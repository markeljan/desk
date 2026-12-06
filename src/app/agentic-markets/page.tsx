"use client";

import { useEffect, useRef, useState } from "react";
import { evaluatePaperPrice, stressProposal } from "@/lib/agentic-markets/policy";
import recordedExample from "../../../docs/agentic-markets/evidence/within-band.json";
import { createPaperReceipt } from "@/lib/agentic-markets/receipt";
import type { EnsEvidence } from "@/lib/agentic-markets/identity";
import type { PoolEvidence } from "@/lib/agentic-markets/uniswap";

export default function AgenticMarketsPage() {
  const [evidence, setEvidence] = useState<PoolEvidence | null>(null);
  const [price, setPrice] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [rehearseUnavailable, setRehearseUnavailable] = useState(false);
  const [receiptStatus, setReceiptStatus] = useState("");
  const [exampleAt, setExampleAt] = useState<number | null>(null);
  const request = useRef(0);
  const [identity, setIdentity] = useState<EnsEvidence | null>(null);
  const [identityBusy, setIdentityBusy] = useState(false);
  const [identityError, setIdentityError] = useState(false);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(interval);
  }, []);
  const activeEvidence = rehearseUnavailable ? null : evidence;
  const outcome = evaluatePaperPrice(price, activeEvidence, exampleAt ?? now);

  async function downloadReceipt() {
    try {
      const output = await createPaperReceipt(price, activeEvidence, exampleAt ?? Date.now(), rehearseUnavailable ? "missing-data-rehearsal" : exampleAt === null ? "live" : "historical-replay");
      const href = URL.createObjectURL(new Blob([JSON.stringify(output, null, 2) + "\n"], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = href;
      link.download = `desk-paper-${output.sha256.slice(0, 12)}.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(href), 1_000);
      setReceiptStatus(`Paper receipt saved · SHA-256 ${output.sha256.slice(0, 12)}…`);
    } catch {
      setReceiptStatus("Could not create a paper receipt in this browser.");
    }
  }

  async function refresh() {
    const seq = ++request.current;
    setBusy(true);
    setNotice("");
    setExampleAt(null);
    setReceiptStatus("");
    setRehearseUnavailable(false);
    setEvidence(null);
    try {
      const response = await fetch("/api/agentic-markets", { cache: "no-store" });
      if (!response.ok) throw new Error("No evidence");
      const body = await response.json() as { evidence: PoolEvidence };
      if (!body.evidence) throw new Error("No evidence");
      if (seq === request.current) {
        setEvidence(body.evidence);
        setPrice(body.evidence.twap?.usdcPerWeth ?? body.evidence.spotUsdcPerWeth);
      }
    } catch {
      if (seq === request.current) setNotice("Base market evidence is unavailable. No price was substituted.");
    } finally {
      if (seq === request.current) setBusy(false);
    }
  }

  function loadRecordedExample() {
    ++request.current;
    setBusy(false);
    setNotice("");
    setReceiptStatus("");
    setRehearseUnavailable(false);
    setExampleAt(Date.parse(recordedExample.payload.evaluatedAt));
    setEvidence(recordedExample.payload.evidence as PoolEvidence);
    setPrice(recordedExample.payload.proposedUsdcPerWeth);
  }

  async function loadIdentity() {
    setIdentity(null);
    setIdentityError(false);
    setIdentityBusy(true);
    try {
      const result = await fetch("/api/agentic-markets/identity", { cache: "no-store" });
      if (!result.ok) throw new Error("No identity evidence");
      const body = await result.json() as { evidence: EnsEvidence };
      if (!body.evidence) throw new Error("No identity evidence");
      setIdentity(body.evidence);
    } catch {
      setIdentityError(true);
    } finally {
      setIdentityBusy(false);
    }
  }

  return (
    <main className="min-h-screen bg-slate-950 px-6 py-12 text-slate-100">
      <div className="mx-auto max-w-3xl space-y-6">
        <a className="text-sky-300 underline" href="/app">Back to Desk</a>
        <p className="text-sm text-sky-300">Agentic Markets · Paper-only demo</p>
        <h1 className="text-4xl font-semibold">Market evidence for paper review</h1>
        <p>Desk checks a paper proposal against the same-block spot and 30-minute reference from one Uniswap v3 pool on Base. A price outside policy goes to human review. Missing evidence blocks the decision.</p>
        <button className="rounded bg-sky-800 px-4 py-2 disabled:opacity-60" disabled={busy} onClick={refresh}>
          {busy ? "Reading Base…" : "Load Uniswap evidence"}
        </button>
        <button className="rounded border border-slate-500 px-4 py-2" onClick={loadRecordedExample}>Load recorded example</button>
        {exampleAt !== null && <p className="rounded border border-amber-700 p-3 text-amber-300">Historical replay. Evaluated as of {new Date(exampleAt).toISOString()}; not a current market decision.</p>}
        {notice && <p role="alert" className="text-amber-300">{notice}</p>}
        {rehearseUnavailable && <p className="text-amber-300">Rehearsal: pool evidence is intentionally hidden from the policy. No outage was inferred.</p>}
        {activeEvidence && evidence && <dl className="space-y-2 rounded border border-slate-700 p-4">
          <div><dt className="font-semibold">Uniswap v3 spot · Base mainnet · 0.05% pool</dt><dd>{evidence.spotUsdcPerWeth} USDC / WETH</dd></div>
          <div><dt className="font-semibold">30-minute pool reference</dt><dd>{evidence.twap ? `${evidence.twap.usdcPerWeth} USDC / WETH · mean tick ${evidence.twap.meanTick}` : "Unavailable. A spot price alone cannot clear review."}</dd></div>
          <div><dt className="font-semibold">Evidence</dt><dd><a className="text-sky-300 underline" href={`https://basescan.org/block/${evidence.blockNumber}`}>Block {evidence.blockNumber}</a> · {evidence.blockTimestamp}</dd><dd className="break-all text-xs">Block hash: {evidence.blockHash}</dd><dd><a className="break-all text-sky-300 underline" href={`https://basescan.org/address/${evidence.pool}`}>Pool {evidence.pool}</a></dd></div>
          <div><dt className="font-semibold">Active pool liquidity (raw, not dollar depth)</dt><dd>{evidence.activeLiquidity}</dd></div>
        </dl>}
        <label className="block space-y-1">Proposed paper reference price (USDC per WETH)
          <input className="block rounded border border-slate-600 bg-slate-900 px-3 py-2" inputMode="decimal" maxLength={32} value={price} onChange={(event) => setPrice(event.target.value)} />
        </label>
        <div className="flex flex-wrap gap-2">
          <button className="rounded border border-slate-500 px-3 py-2 disabled:opacity-60" disabled={!evidence?.twap} onClick={() => { if (evidence?.twap) { setRehearseUnavailable(false); setPrice(evidence.twap.usdcPerWeth); } }}>Use pool reference</button>
          <button className="rounded border border-slate-500 px-3 py-2 disabled:opacity-60" disabled={!evidence?.twap} onClick={() => { const stress = evidence?.twap && stressProposal(evidence.twap.usdcPerWeth); if (stress) { setRehearseUnavailable(false); setPrice(stress); } }}>Stress proposal +3%</button>
          <button className="rounded border border-slate-500 px-3 py-2" aria-pressed={rehearseUnavailable} onClick={() => setRehearseUnavailable(value => !value)}>{rehearseUnavailable ? "Restore evidence" : "Rehearse missing evidence"}</button>
        </div>
        <div aria-live="polite" className="space-y-2 rounded border border-slate-700 p-4">
          <p className="font-semibold">{outcome.message}</p>
          <p className="text-sm text-slate-400">{outcome.code}{"deviationBps" in outcome ? ` · proposal ${outcome.deviationBps} bps · spot ${outcome.marketDeviationBps} bps from the 30-minute reference` : ""}</p>
        </div>
        <button className="rounded bg-sky-800 px-4 py-2" onClick={downloadReceipt}>Download paper decision receipt</button>
        <p aria-live="polite" className="text-xs text-slate-300">{receiptStatus}</p>
        <section className="space-y-3 rounded border border-slate-700 p-4">
          <h2 className="font-semibold">ENS reference identity</h2>
          <p className="text-sm">Resolve a public name against the Ethereum mainnet Universal Resolver. This is identity evidence only, not proof of wallet control or PM authority.</p>
          <button className="rounded bg-sky-800 px-4 py-2 disabled:opacity-60" disabled={identityBusy} onClick={loadIdentity}>
            {identityBusy ? "Resolving ENS…" : "Resolve ENS reference"}
          </button>
          {identityError && <p role="alert" className="text-amber-300">ENS evidence is unavailable; no address was substituted.</p>}
          {identity && (
            <div className="space-y-1 break-words text-sm" aria-live="polite">
              <p>{identity.name}: {identity.address ?? "No address at this block"}</p>
              <p>{identity.state === "observed" ? "Public example; no Desk reviewer binding configured." : identity.state === "match" ? "Matches the configured public reference. No permissions granted." : identity.state === "mismatch" ? "Does not match the configured public reference." : "Unresolved; no address verified."}</p>
              <p><a className="text-sky-300 underline" href={`https://etherscan.io/block/${identity.blockNumber}`}>Ethereum block {identity.blockNumber}</a> · {identity.blockTimestamp}</p>
            </div>
          )}
        </section>
        <p className="text-sm text-slate-400">The decision is advisory and does not change Desk&apos;s ledger, approve a ticket, or execute a trade. The spot and the time-weighted reference come from one pool, not independent oracles. The receipt checksum is not a signature.</p>
      </div>
    </main>
  );
}
