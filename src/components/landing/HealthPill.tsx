"use client";

import { useEffect, useState } from "react";
import type { HealthResponse } from "@/lib/contracts";

/** The five sponsor integrations counted in the nav pill (the paper execution gate is separate). */
const INTEGRATIONS = ["mongodb", "cognee", "coder", "claude", "you"] as const;

type PillState =
  | { kind: "loading" }
  | { kind: "ready"; live: number; total: number }
  | { kind: "unavailable" };

export function HealthPill() {
  const [state, setState] = useState<PillState>({ kind: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    fetch("/api/health", { cache: "no-store", signal: controller.signal })
      .then((response) => (response.ok ? (response.json() as Promise<HealthResponse>) : Promise.reject()))
      .then((health) => {
        const live = INTEGRATIONS.filter((key) => health?.sponsors?.[key]?.state === "live").length;
        setState({ kind: "ready", live, total: INTEGRATIONS.length });
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ kind: "unavailable" });
      })
      .finally(() => clearTimeout(timer));
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, []);

  const allLive = state.kind === "ready" && state.live === state.total;
  const dot =
    state.kind === "loading"
      ? "bg-zinc-600"
      : state.kind === "unavailable"
        ? "bg-zinc-500"
        : allLive
          ? "bg-emerald-400"
          : "bg-amber-400";
  const label =
    state.kind === "loading"
      ? "Checking integrations"
      : state.kind === "unavailable"
        ? "Status unavailable"
        : `${allLive ? "Live" : "Partial"} · ${state.live}/${state.total} Integrations`;

  return (
    <span
      role="status"
      className="hidden items-center gap-2 rounded-full border border-zinc-800 px-3 py-1.5 text-[12px] font-medium text-zinc-300 lg:inline-flex"
    >
      <span className="relative flex h-1.5 w-1.5">
        {allLive ? (
          <span className="desk-animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400" />
        ) : null}
        <span className={`relative inline-flex h-1.5 w-1.5 rounded-full ${dot}`} />
      </span>
      <span className="tabular-nums">{label}</span>
    </span>
  );
}
