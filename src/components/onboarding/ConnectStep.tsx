"use client";

import { useRef, useState } from "react";
import type { ConnectorIngestRequest, MemoryQueryResponse, SanitizedDropDocument } from "@/lib/contracts";
import {
  AlertIcon,
  ArrowRightIcon,
  BlotterIcon,
  CheckIcon,
  GlobeIcon,
  PolicyIcon,
  Spinner,
  UploadIcon,
  WireIcon,
} from "@/components/landing/icons";

export type ConnectorKey = ConnectorIngestRequest["connector"];

export interface ConnectorState {
  status: "idle" | "loading" | "connected" | "error";
  drop?: SanitizedDropDocument;
  mode?: "live" | "emulated" | "fallback";
  error?: string;
}

export interface UploadState {
  status: "idle" | "loading" | "done" | "error";
  fileName?: string;
  drop?: SanitizedDropDocument;
  error?: string;
}

export type MemoryState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; result: MemoryQueryResponse }
  | { status: "error"; error: string };

export const CORE_CONNECTORS: ConnectorKey[] = ["ems_fix_blotter", "firm_policy", "market_wire"];
export const ALL_CONNECTORS: ConnectorKey[] = [...CORE_CONNECTORS, "you_news"];

function plural(count: number, word: string) {
  return `${count.toLocaleString("en-US")} ${word}${count === 1 ? "" : "s"}`;
}

interface ConnectorSpec {
  key: ConnectorKey;
  name: string;
  summary: string;
  optional?: boolean;
  Icon: typeof BlotterIcon;
  /** Plain-English description of what attaching this source unlocked. */
  effect: (drop: SanitizedDropDocument, mode?: ConnectorState["mode"]) => string;
  capability: string;
  capabilityIdle: string;
  capabilityLive: (drop: SanitizedDropDocument) => string;
}

const SPECS: ConnectorSpec[] = [
  {
    key: "ems_fix_blotter",
    name: "EMS / FIX Trade Blotter",
    summary: "Historical firm fills.",
    Icon: BlotterIcon,
    effect: () => "Desk now remembers NVDA's -6.4% (-$294,400) loss in FIX #88412.",
    capability: "Historical Memory",
    capabilityIdle: "Attach the FIX blotter so agents can recall past fills.",
    capabilityLive: (drop) => `Agents can recall ${plural(drop.sanitization.normalizedRecordsCount, "past fill")}.`,
  },
  {
    key: "firm_policy",
    name: "Firm Ethos & Risk Mandate",
    summary: "Written Policy §3.1–§3.4 rules.",
    Icon: PolicyIcon,
    effect: () => "Risk Officer now enforces Policy §3.2 ($250k cap & 3.5% stop).",
    capability: "Risk Policy Guardrails",
    capabilityIdle: "Attach the risk mandate so the Risk Officer has rules to enforce.",
    capabilityLive: () => "Every proposal is checked against Policy §3.1–§3.4.",
  },
  {
    key: "market_wire",
    name: "Breaking Catalyst Wire",
    summary: "Live wire carrying a mock SSN and a prompt-injection test.",
    Icon: WireIcon,
    effect: (drop) => {
      const pii = drop.sanitization.piiRedactedCount;
      const flags = drop.sanitization.promptInjectionFlags.length;
      if (flags > 0) {
        return `Firewall stripped ${plural(pii, "PII field")} & blocked a hidden MARKET-BUY prompt injection before indexing.`;
      }
      return `Firewall stripped ${plural(pii, "PII field")} before indexing. No injection was found in this payload.`;
    },
    capability: "Threat Firewall",
    capabilityIdle: "Attach the catalyst wire to see the firewall catch a real attack.",
    capabilityLive: (drop) =>
      `Proven on live data: ${plural(drop.sanitization.piiRedactedCount, "PII field")} redacted, ${plural(
        drop.sanitization.promptInjectionFlags.length,
        "injection"
      )} blocked.`,
  },
  {
    key: "you_news",
    name: "You.com Live Market Wire",
    summary: "Real-time web citations.",
    optional: true,
    Icon: GlobeIcon,
    effect: (drop, mode) =>
      mode === "fallback"
        ? "You.com was not reachable, so Desk indexed the seeded wire instead. Live citations start once it connects."
        : `Agents can now cite ${plural(drop.sanitization.normalizedRecordsCount, "live web source")} next to firm memory.`,
    capability: "Live Web Citations",
    capabilityIdle: "Optional. Attach You.com for real-time sources.",
    capabilityLive: () => "Agents back claims with real-time web sources.",
  },
];

const MODE_LABEL: Record<NonNullable<ConnectorState["mode"]>, string> = {
  live: "Live source",
  emulated: "Seeded demo source",
  fallback: "Offline fallback",
};

/* ───────────────────────────── connector card ───────────────────────────── */

function Stat({ value, label, tone = "neutral" }: { value: number; label: string; tone?: "neutral" | "rose" }) {
  return (
    <div>
      <dd className={`desk-num text-[20px] font-medium leading-none ${tone === "rose" ? "text-rose-300" : "text-zinc-50"}`}>
        {value.toLocaleString("en-US")}
      </dd>
      <dt className={`mt-1.5 text-[12.5px] ${tone === "rose" ? "text-rose-300" : "text-zinc-400"}`}>{label}</dt>
    </div>
  );
}

function ConnectorCard({
  spec,
  state,
  onAttach,
}: {
  spec: ConnectorSpec;
  state: ConnectorState;
  onAttach: () => void;
}) {
  const { Icon } = spec;
  const connected = state.status === "connected" && state.drop;
  const flags = state.drop?.sanitization.promptInjectionFlags ?? [];

  return (
    <li
      className={`rounded-[14px] border bg-[#0d1117] transition-colors ${
        connected ? "border-emerald-500/30" : "border-zinc-800"
      }`}
    >
      <div className="flex items-center gap-4 p-5">
        <span
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] ${
            connected ? "bg-emerald-500/10 text-emerald-300" : "bg-[#151b23] text-zinc-300"
          }`}
        >
          <Icon width={18} height={18} />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="flex flex-wrap items-center gap-x-2 text-[15px] font-semibold text-zinc-50">
            {spec.name}
            {spec.optional ? <span className="text-[12.5px] font-normal text-zinc-400">Optional</span> : null}
          </h3>
          <p className="mt-0.5 text-[13.5px] text-zinc-400">{spec.summary}</p>
        </div>
        <div className="shrink-0" aria-live="polite">
          {state.status === "connected" ? (
            <span className="inline-flex items-center gap-1.5 text-[13.5px] font-medium text-emerald-300">
              <CheckIcon />
              Connected
            </span>
          ) : state.status === "loading" ? (
            <span className="inline-flex items-center gap-2 text-[13.5px] text-zinc-300">
              <Spinner />
              Attaching…
            </span>
          ) : (
            <div className="flex items-center gap-3">
              <span className="hidden text-[13px] text-zinc-400 sm:inline">Not Connected</span>
              <button
                type="button"
                onClick={onAttach}
                className="h-9 rounded-[10px] border border-zinc-700 px-4 text-[13.5px] font-medium text-zinc-100 transition-colors hover:border-emerald-500/60 hover:bg-emerald-500/10 hover:text-emerald-200"
              >
                {state.status === "error" ? "Retry" : "Attach"}
                <span className="sr-only"> {spec.name}</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {state.status === "error" ? (
        <p role="alert" className="flex items-start gap-2 border-t border-zinc-800 px-5 py-3.5 text-[13.5px] text-rose-300">
          <AlertIcon className="mt-0.5 shrink-0" />
          <span>Could not attach this source. {state.error} Select Retry to try again.</span>
        </p>
      ) : null}

      {connected && state.drop ? (
        <div className="desk-animate-rise border-t border-zinc-800/80 px-5 pb-5 pt-4">
          <div className="flex items-baseline justify-between gap-3">
            <h4 className="text-[12.5px] font-medium text-zinc-400">Data received</h4>
            {state.mode ? <span className="text-[12.5px] text-zinc-400">{MODE_LABEL[state.mode]}</span> : null}
          </div>
          <dl className="mt-3 grid grid-cols-3 gap-4">
            <Stat value={state.drop.sanitization.normalizedRecordsCount} label="records normalized" />
            <Stat value={state.drop.sanitization.piiRedactedCount} label="PII redacted" />
            <Stat
              value={flags.length}
              label={flags.length === 1 ? "prompt injection neutralized" : "prompt injections neutralized"}
              tone={flags.length > 0 ? "rose" : "neutral"}
            />
          </dl>
          {flags.length > 0 ? (
            <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Blocked injection patterns">
              {flags.slice(0, 4).map((flag) => (
                <li key={flag} className="desk-num rounded-md bg-rose-500/10 px-2 py-1 text-[12px] text-rose-300">
                  {flag}
                </li>
              ))}
            </ul>
          ) : null}
          <h4 className="mt-5 text-[12.5px] font-medium text-zinc-400">Effect on Desk</h4>
          <p className="mt-1.5 text-[14.5px] leading-relaxed text-zinc-100">{spec.effect(state.drop, state.mode)}</p>
        </div>
      ) : null}
    </li>
  );
}

/* ───────────────────────────── custom file drop ───────────────────────────── */

function FileDropBar({ upload, onFile }: { upload: UploadState; onFile: (file: File) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  return (
    <div
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        const file = event.dataTransfer.files?.[0];
        if (file) onFile(file);
      }}
      className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[14px] border border-dashed px-5 py-3.5 text-[13.5px] transition-colors ${
        dragging ? "border-cyan-400/70 bg-cyan-500/5 text-zinc-100" : "border-zinc-700 text-zinc-400"
      }`}
    >
      {upload.status === "loading" ? <Spinner className="text-zinc-300" /> : <UploadIcon className="text-zinc-300" />}
      <span className="min-w-0 flex-1" aria-live="polite">
        {upload.status === "idle" && "Or drop a custom CSV / JSON / MD file"}
        {upload.status === "loading" && `Sanitizing ${upload.fileName}…`}
        {upload.status === "done" && upload.drop && (
          <span className="text-zinc-200">
            {upload.fileName}: {plural(upload.drop.sanitization.normalizedRecordsCount, "record")} normalized,{" "}
            {upload.drop.sanitization.piiRedactedCount} PII redacted,{" "}
            {plural(upload.drop.sanitization.promptInjectionFlags.length, "injection")} neutralized.
          </span>
        )}
        {upload.status === "error" && (
          <span className="text-rose-300">
            {upload.fileName} was not ingested. {upload.error}
          </span>
        )}
      </span>
      <button
        type="button"
        disabled={upload.status === "loading"}
        onClick={() => inputRef.current?.click()}
        className="font-medium text-zinc-100 underline decoration-zinc-600 underline-offset-4 transition-colors hover:decoration-zinc-300 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {upload.status === "idle" ? "Browse files" : "Choose another file"}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept=".csv,.json,.md,.markdown,.txt,.fix"
        className="sr-only"
        tabIndex={-1}
        aria-label="Upload a custom CSV, JSON, or Markdown file"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onFile(file);
          event.target.value = "";
        }}
      />
    </div>
  );
}

/* ───────────────────────────── effect preview ───────────────────────────── */

const CHAIN: Array<{ label: string; needs: ConnectorKey; source: string }> = [
  { label: "FIX #88412", needs: "ems_fix_blotter", source: "FIX blotter" },
  { label: "Policy §3.2", needs: "firm_policy", source: "risk mandate" },
  { label: "NVDA Blackwell Catalyst", needs: "market_wire", source: "catalyst wire" },
];

function InsightCard({
  memory,
  connectors,
  connectedCount,
  onRetry,
}: {
  memory: MemoryState;
  connectors: Record<ConnectorKey, ConnectorState>;
  connectedCount: number;
  onRetry: () => void;
}) {
  const [expanded, setExpanded] = useState(false);

  if (connectedCount < 2) {
    return (
      <div className="rounded-xl border border-dashed border-zinc-700 px-4 py-5">
        <p className="text-[14px] font-medium text-zinc-200">Knowledge graph insight</p>
        <p className="mt-1.5 text-[13.5px] leading-relaxed text-zinc-400">
          {connectedCount === 0
            ? "Attach two sources and Desk will ask Cognee how they connect."
            : "One more source and Desk will ask Cognee how they connect."}
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-xl bg-[#151b23] p-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[14px] font-medium text-zinc-100">Knowledge graph insight</p>
        {memory.status === "ready" ? (
          <span className="text-[12.5px] text-cyan-300">
            {memory.result.provider === "cognee_live" ? "Cognee live" : "Local graph fallback"}
          </span>
        ) : null}
      </div>

      <ol className="mt-4 flex flex-col gap-1.5">
        {CHAIN.map((link, index) => {
          const linked = connectors[link.needs].status === "connected";
          return (
            <li key={link.label} className="flex flex-col gap-1.5">
              <span
                className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-[13px] ${
                  linked ? "border-cyan-500/30 text-cyan-200" : "border-dashed border-zinc-700 text-zinc-400"
                }`}
              >
                <span className={linked ? "desk-num font-medium" : "desk-num"}>{link.label}</span>
                <span className="text-[12px] text-zinc-400">{linked ? "linked" : `needs ${link.source}`}</span>
              </span>
              {index < CHAIN.length - 1 ? (
                <ArrowRightIcon className="ml-4 rotate-90 text-zinc-600" />
              ) : null}
            </li>
          );
        })}
      </ol>

      <div className="mt-4 border-t border-zinc-800 pt-4" aria-live="polite">
        {memory.status === "loading" || memory.status === "idle" ? (
          <p className="flex items-center gap-2 text-[13.5px] text-zinc-300">
            <Spinner />
            Asking Cognee how these sources connect…
          </p>
        ) : memory.status === "error" ? (
          <p className="text-[13.5px] leading-relaxed text-rose-300">
            The memory query did not finish. {memory.error}{" "}
            <button
              type="button"
              onClick={onRetry}
              className="font-medium text-zinc-100 underline decoration-zinc-600 underline-offset-4 hover:decoration-zinc-300"
            >
              Ask again
            </button>
          </p>
        ) : (
          <>
            <p className="desk-num text-[12.5px] text-zinc-400">
              {plural(memory.result.nodes.length, "node")} · {plural(memory.result.edges.length, "edge")} ·{" "}
              {plural(memory.result.citations.length, "citation")}
            </p>
            <p
              className={`mt-2 whitespace-pre-line text-[14px] leading-relaxed text-zinc-200 ${
                expanded ? "" : "line-clamp-5"
              }`}
            >
              {memory.result.answer || "Cognee returned the graph but no written synthesis for this query."}
            </p>
            {memory.result.answer.length > 280 ? (
              <button
                type="button"
                onClick={() => setExpanded((value) => !value)}
                aria-expanded={expanded}
                className="mt-2 text-[13px] font-medium text-zinc-100 underline decoration-zinc-600 underline-offset-4 hover:decoration-zinc-300"
              >
                {expanded ? "Show less" : "Read the full synthesis"}
              </button>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

/* ───────────────────────────── step 2 ───────────────────────────── */

export function ConnectStep({
  connectors,
  upload,
  memory,
  autoRunning,
  onAttach,
  onAttachCore,
  onFile,
  onRetryMemory,
  onContinue,
}: {
  connectors: Record<ConnectorKey, ConnectorState>;
  upload: UploadState;
  memory: MemoryState;
  autoRunning: boolean;
  onAttach: (key: ConnectorKey) => void;
  onAttachCore: () => void;
  onFile: (file: File) => void;
  onRetryMemory: () => void;
  onContinue: () => void;
}) {
  const connectedCount = ALL_CONNECTORS.filter((key) => connectors[key].status === "connected").length;
  const coreDone = CORE_CONNECTORS.every((key) => connectors[key].status === "connected");
  const busy = autoRunning || ALL_CONNECTORS.some((key) => connectors[key].status === "loading");

  return (
    <>
      <div className="mx-auto w-full max-w-[1160px] px-6 pb-32 pt-10 lg:px-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.025em] text-zinc-50">
              Connect your sources
            </h1>
            <p className="mt-2 max-w-[60ch] text-[15px] leading-relaxed text-zinc-400">
              Apex Ridge starts with nothing attached. Attach a source to see the data arrive and what it changes.
            </p>
          </div>
          <button
            type="button"
            onClick={onAttachCore}
            disabled={coreDone || busy}
            className="inline-flex h-10 items-center gap-2 rounded-[10px] border border-zinc-700 px-4 text-[14px] font-medium text-zinc-100 transition-colors hover:border-zinc-500 hover:bg-zinc-900/60 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {autoRunning ? <Spinner /> : null}
            {coreDone ? "Core 3 connected" : "Connect Core 3 Automatically"}
          </button>
        </div>

        <div className="mt-8 grid items-start gap-8 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
          <section aria-label="Connectors">
            <ul className="space-y-3">
              {SPECS.map((spec) => (
                <ConnectorCard
                  key={spec.key}
                  spec={spec}
                  state={connectors[spec.key]}
                  onAttach={() => onAttach(spec.key)}
                />
              ))}
            </ul>
            <div className="mt-3">
              <FileDropBar upload={upload} onFile={onFile} />
            </div>
          </section>

          <aside
            aria-label="How Desk connects the dots"
            className="rounded-[14px] border border-zinc-800 bg-[#0d1117] p-5 lg:sticky lg:top-[88px]"
          >
            <h2 className="text-[17px] font-semibold tracking-[-0.01em] text-zinc-50">How Desk connects the dots</h2>
            <p className="mt-1 text-[13.5px] text-zinc-400">Updates as each source attaches.</p>

            <ul className="mt-5 space-y-4">
              {SPECS.map((spec) => {
                const state = connectors[spec.key];
                const degraded = spec.key === "you_news" && state.mode === "fallback";
                const live = state.status === "connected" && state.drop && !degraded;
                return (
                  <li key={spec.key} className="flex gap-3">
                    <span
                      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                        live ? "bg-emerald-500/15 text-emerald-300" : "border border-zinc-700 text-transparent"
                      }`}
                    >
                      <CheckIcon width={12} height={12} />
                    </span>
                    <div className="min-w-0">
                      <p className={`text-[14.5px] font-medium ${live ? "text-zinc-50" : "text-zinc-300"}`}>
                        {spec.capability}
                        <span className="sr-only">{live ? " (active)" : " (not active yet)"}</span>
                      </p>
                      <p className="mt-0.5 text-[13.5px] leading-relaxed text-zinc-400">
                        {degraded
                          ? "Attached in offline fallback. Live citations start once You.com is reachable."
                          : live && state.drop
                            ? spec.capabilityLive(state.drop)
                            : spec.capabilityIdle}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>

            <div className="mt-6">
              <InsightCard
                memory={memory}
                connectors={connectors}
                connectedCount={connectedCount}
                onRetry={onRetryMemory}
              />
            </div>
          </aside>
        </div>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-zinc-800 bg-[#07090d]/95 backdrop-blur-md">
        <div className="mx-auto flex h-[72px] w-full max-w-[1160px] items-center justify-between gap-4 px-6 lg:px-10">
          <p className="text-[14.5px] text-zinc-300" aria-live="polite">
            <span className="desk-num font-medium text-zinc-50">{connectedCount} of 4</span> connectors active
            {connectedCount === 0 ? <span className="text-zinc-400"> · attach one to continue</span> : null}
          </p>
          <button
            type="button"
            onClick={onContinue}
            disabled={connectedCount < 1}
            className="inline-flex h-11 items-center gap-2 rounded-[10px] bg-emerald-500 px-5 text-[14.5px] font-semibold text-[#04130d] transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:bg-zinc-800 disabled:text-zinc-400"
          >
            Continue to Launch
            <ArrowRightIcon />
          </button>
        </div>
      </div>
    </>
  );
}
