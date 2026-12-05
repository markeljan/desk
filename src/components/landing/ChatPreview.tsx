"use client";

import { useState } from "react";
import { BlockIcon, CheckIcon } from "./icons";

type Gate = "pending" | "approved" | "rejected";

function Avatar({ initials, tone }: { initials: string; tone: "cyan" | "amber" | "emerald" }) {
  const tones = {
    cyan: "bg-cyan-500/10 text-cyan-300",
    amber: "bg-amber-500/10 text-amber-300",
    emerald: "bg-emerald-500/10 text-emerald-300",
  } as const;
  return (
    <span
      aria-hidden="true"
      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[11px] font-semibold ${tones[tone]}`}
    >
      {initials}
    </span>
  );
}

function Ref({ children }: { children: React.ReactNode }) {
  return (
    <span className="desk-num whitespace-nowrap rounded-md bg-cyan-500/10 px-1.5 py-0.5 text-[12px] text-cyan-300">
      {children}
    </span>
  );
}

/**
 * Sample #desk-equities thread shown in the hero. The copy mirrors the seeded
 * demo scenario; the approval gate is interactive so visitors feel the one
 * action only a human can take.
 */
export function ChatPreview() {
  const [gate, setGate] = useState<Gate>("pending");

  return (
    <figure className="rounded-[14px] border border-zinc-800 bg-[#0d1117]">
      <figcaption className="flex items-center justify-between border-b border-zinc-800/80 px-5 py-3">
        <span className="text-[13px] font-semibold text-zinc-100">
          <span className="text-zinc-500"># </span>desk-equities
        </span>
        <span className="text-[12px] text-zinc-400">Sample thread</span>
      </figcaption>

      <ol className="space-y-5 px-5 py-5">
        <li className="desk-animate-rise flex gap-3" style={{ animationDelay: "80ms" }}>
          <Avatar initials="EA" tone="cyan" />
          <div className="min-w-0">
            <p className="text-[13px]">
              <span className="font-semibold text-zinc-100">Equity Analyst</span>
              <span className="ml-2 text-[12px] text-zinc-400">Claude · Coder workspace</span>
            </p>
            <p className="mt-1 text-[14px] leading-relaxed text-zinc-300">
              The Blackwell supply catalyst just hit the wire. Proposing{" "}
              <span className="desk-num font-medium text-zinc-100">BUY 2,400 NVDA</span>.
            </p>
          </div>
        </li>

        <li className="desk-animate-rise flex gap-3" style={{ animationDelay: "260ms" }}>
          <Avatar initials="RO" tone="amber" />
          <div className="min-w-0">
            <p className="text-[13px]">
              <span className="font-semibold text-zinc-100">Risk Officer</span>
              <span className="ml-2 text-[12px] text-zinc-400">Claude · Coder workspace</span>
            </p>
            <p className="mt-1 text-[14px] leading-relaxed text-zinc-300">
              Graph memory links this to <Ref>FIX #88412</Ref>, the NVDA drawdown that triggered{" "}
              <Ref>Policy §3.2</Ref>. Resizing to{" "}
              <span className="desk-num font-medium text-zinc-100">1,600 NVDA</span> with a 3.5% stop.
            </p>
          </div>
        </li>

        <li className="desk-animate-rise" style={{ animationDelay: "440ms" }}>
          <div className="rounded-xl bg-[#151b23] p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="desk-num text-[14px] font-medium text-zinc-100">BUY 1,600 NVDA</p>
                <p className="mt-0.5 text-[12px] text-zinc-400" aria-live="polite">
                  {gate === "pending" && "Above the $100k auto-execute limit · escalated to the Human PM"}
                  {gate === "approved" && "Approved by Human PM · paper fill recorded on the ledger"}
                  {gate === "rejected" && "Rejected by Human PM · nothing was sent to the broker"}
                </p>
              </div>
              {gate === "pending" ? (
                <div className="flex shrink-0 gap-2">
                  <button
                    type="button"
                    onClick={() => setGate("rejected")}
                    className="rounded-lg border border-zinc-700 px-3 py-1.5 text-[13px] font-medium text-zinc-200 transition-colors hover:border-zinc-500 hover:text-zinc-50"
                  >
                    Reject
                  </button>
                  <button
                    type="button"
                    onClick={() => setGate("approved")}
                    className="rounded-lg bg-emerald-500 px-3 py-1.5 text-[13px] font-semibold text-[#04130d] transition-colors hover:bg-emerald-400"
                  >
                    Approve
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setGate("pending")}
                  className="shrink-0 text-[12px] font-medium text-zinc-400 underline decoration-zinc-700 underline-offset-4 transition-colors hover:text-zinc-100"
                >
                  Replay
                </button>
              )}
            </div>
            <p
              className={`mt-3 flex items-center gap-2 border-t border-zinc-800 pt-3 text-[12px] ${
                gate === "approved" ? "text-emerald-300" : "text-zinc-400"
              }`}
            >
              {gate === "approved" ? <CheckIcon className="shrink-0" /> : <BlockIcon className="shrink-0 text-rose-400" />}
              {gate === "approved" ? (
                <span>Only the human approval unlocked this block.</span>
              ) : (
                <span>
                  Agents fill alone only inside the mandate. Here their attempts return{" "}
                  <span className="desk-num text-rose-300">HTTP 403</span>.
                </span>
              )}
            </p>
          </div>
        </li>
      </ol>
    </figure>
  );
}
