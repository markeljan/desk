"use client";

import { useEffect, useRef, useState } from "react";
import { evaluatePaperPrice } from "@/lib/agentic-markets/policy";
import type { EnsEvidence } from "@/lib/agentic-markets/identity";
import type { PoolEvidence } from "@/lib/agentic-markets/uniswap";

export default function AgenticMarketsPage() {
  const [evidence, setEvidence] = useState<PoolEvidence | null>(null);
  const [price, setPrice] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const request = useRef(0);
  const [identity, setIdentity] = useState<EnsEvidence | null>(null);
  const [identityBusy, setIdentityBusy] = useState(false);
  const [identityError, setIdentityError] = useState(false);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(interval);
  }, []);
  const outcome = evaluatePaperPrice(price, evidence, now);

  async function refresh() {
    const seq = ++request.current;
    setBusy(true);
    setNotice("");
    setEvidence(null);
    try {
      const response = await fetch("/api/agentic-markets", { cache: "no-store" });
      if (!response.ok) throw new Error("No evidence");
      const body = await response.json() as { evidence: PoolEvidence };
      if (!body.evidence) throw new Error("No evidence");
      if (seq === request.current) {
        setEvidence(body.evidence);
        setPrice(body.evidence.spotUsdcPerWeth);
      }
    } catch {
      if (seq === request.current) setNotice("Base market evidence is unavailable. No price was substituted.");
    } finally {
      if (seq === request.current) setBusy(false);
    }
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
        <p>Desk checks a proposed WETH reference price against the Uniswap v3 WETH/USDC pool on Base. This is a spot observation, not a quote, oracle, order, or approval.</p>
        <button className="rounded bg-sky-800 px-4 py-2 disabled:opacity-60" disabled={busy} onClick={refresh}>
          {busy ? "Reading Base…" : "Load Uniswap evidence"}
        </button>
        {notice && <p role="alert" className="text-amber-300">{notice}</p>}
        {evidence && <dl className="space-y-2 rounded border border-slate-700 p-4">
          <div><dt className="font-semibold">Uniswap v3 spot · Base mainnet · 0.05% pool</dt><dd>{evidence.spotUsdcPerWeth} USDC / WETH</dd></div>
          <div><dt className="font-semibold">Evidence</dt><dd><a className="text-sky-300 underline" href={`https://basescan.org/block/${evidence.blockNumber}`}>Block {evidence.blockNumber}</a> · {evidence.blockTimestamp}</dd><dd><a className="break-all text-sky-300 underline" href={`https://basescan.org/address/${evidence.pool}`}>Pool {evidence.pool}</a></dd></div>
          <div><dt className="font-semibold">Active pool liquidity (raw, not dollar depth)</dt><dd>{evidence.activeLiquidity}</dd></div>
        </dl>}
        <label className="block space-y-1">Proposed paper reference price (USDC per WETH)
          <input className="block rounded border border-slate-600 bg-slate-900 px-3 py-2" inputMode="decimal" value={price} onChange={(event) => setPrice(event.target.value)} />
        </label>
        <p aria-live="polite" className="rounded border border-slate-700 p-4">{outcome.message}{"deviationBps" in outcome ? ` Deviation: ${outcome.deviationBps} bps.` : ""}</p>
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
        <p className="text-sm text-slate-400">The decision is advisory and does not change Desk&apos;s ledger, approve a ticket, or execute a trade. Spot prices can move or be manipulated.</p>
      </div>
    </main>
  );
}
