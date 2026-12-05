"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type {
  AlphaSignalDocument,
  ConnectorIngestResponse,
  DeliberateResponse,
  HealthResponse,
  MemoryQueryResponse,
  SanitizedDropDocument,
  SponsorHealthEntry,
} from "@/lib/contracts";
import {
  AlertIcon,
  ArrowRightIcon,
  CheckIcon,
  DeskMark,
  LockIcon,
  RefreshIcon,
  Spinner,
} from "@/components/landing/icons";
import { call, postJson } from "./api";
import {
  ALL_CONNECTORS,
  CORE_CONNECTORS,
  ConnectStep,
  type ConnectorKey,
  type ConnectorState,
  type MemoryState,
  type UploadState,
} from "./ConnectStep";

type Step = 1 | 2 | 3;

const MEMORY_QUERY = "NVDA prior drawdown FIX #88412 and Policy 3.2";

const EMPTY_CONNECTORS: Record<ConnectorKey, ConnectorState> = {
  ems_fix_blotter: { status: "idle" },
  firm_policy: { status: "idle" },
  market_wire: { status: "idle" },
  you_news: { status: "idle" },
};

const PRIMARY =
  "inline-flex h-11 items-center justify-center gap-2 rounded-[10px] bg-emerald-500 px-5 text-[14.5px] font-semibold text-[#04130d] transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:bg-zinc-800 disabled:text-zinc-400";

/* ───────────────────────────── header ───────────────────────────── */

const STEP_LABELS: Array<{ step: Step; label: string }> = [
  { step: 1, label: "Organization" },
  { step: 2, label: "Connect Sources" },
  { step: 3, label: "Launch Workspace" },
];

function Stepper({ current, reachable, onSelect }: { current: Step; reachable: Step; onSelect: (step: Step) => void }) {
  return (
    <ol className="hidden items-center gap-2 text-[13.5px] md:flex" aria-label="Onboarding progress">
      {STEP_LABELS.map(({ step, label }, index) => {
        const done = step < current;
        const active = step === current;
        const canVisit = step <= reachable && !active;
        return (
          <li key={step} className="flex items-center gap-2">
            {index > 0 ? <span className="h-px w-6 bg-zinc-800" aria-hidden="true" /> : null}
            <button
              type="button"
              disabled={!canVisit}
              onClick={() => onSelect(step)}
              aria-current={active ? "step" : undefined}
              className={`flex items-center gap-2 rounded-lg px-2 py-1.5 transition-colors disabled:cursor-default ${
                active ? "text-zinc-50" : done ? "text-zinc-300 hover:text-zinc-50" : "text-zinc-400"
              } ${canVisit ? "hover:bg-zinc-900" : ""}`}
            >
              <span
                className={`desk-num flex h-5 w-5 items-center justify-center rounded-full text-[11.5px] font-medium ${
                  active
                    ? "bg-emerald-500 text-[#04130d]"
                    : done
                      ? "bg-emerald-500/15 text-emerald-300"
                      : "border border-zinc-700 text-zinc-400"
                }`}
              >
                {done ? <CheckIcon width={12} height={12} /> : step}
              </span>
              <span className={active ? "font-medium" : ""}>
                <span className="sr-only">Step {step}: </span>
                {label}
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

/* ───────────────────────────── step 1 ───────────────────────────── */

const GOVERNANCE = [
  {
    name: "PII & Prompt-Injection Firewall",
    policy: "Policy §3.4",
    body: "Every source is scrubbed before agents or memory can read it.",
  },
  {
    name: "Coder Zero-Secret Agent Isolation",
    policy: "Policy §3.3",
    body: "Agents work in Coder workspaces that hold no brokerage keys.",
  },
  {
    name: "Bounded Autonomy Mandate",
    policy: "Auto ≤ $100k · Escalate above",
    body: "Auto-executes high-conviction trades inside PM safe limits; larger blocks require human PM approval.",
  },
];

function LockedSwitch({ label }: { label: string }) {
  return (
    <span
      role="switch"
      aria-checked="true"
      aria-disabled="true"
      aria-label={`${label}: on, required`}
      className="flex h-6 w-10 shrink-0 items-center justify-end rounded-full bg-emerald-500 p-0.5"
    >
      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#04130d] text-emerald-300">
        <LockIcon width={11} height={11} />
      </span>
    </span>
  );
}

function OrganizationStep({
  startFresh,
  setStartFresh,
  working,
  error,
  onContinue,
}: {
  startFresh: boolean;
  setStartFresh: (value: boolean) => void;
  working: boolean;
  error: string | null;
  onContinue: () => void;
}) {
  return (
    <div className="mx-auto w-full max-w-[640px] px-6 pb-20 pt-14">
      <h1 className="text-[30px] font-semibold leading-tight tracking-[-0.025em] text-zinc-50">
        Welcome. Let&apos;s set up your desk.
      </h1>
      <p className="mt-3 text-[15.5px] leading-relaxed text-zinc-400">
        Three short steps: confirm the organization, attach its data, and open the team chat.
      </p>

      <section aria-label="Organization" className="mt-9 rounded-[14px] border border-zinc-800 bg-[#0d1117] p-6">
        <div className="flex items-center gap-4">
          <span
            aria-hidden="true"
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-[15px] font-semibold text-emerald-300"
          >
            AR
          </span>
          <div className="min-w-0">
            <p className="text-[18px] font-semibold tracking-[-0.01em] text-zinc-50">Apex Ridge Trading</p>
            <p className="mt-0.5 text-[14px] text-zinc-400">
              <span className="desk-num text-zinc-200">$5,000,000</span> Tactical Equities Sleeve
            </p>
          </div>
        </div>

        <h2 className="mt-7 text-[14px] font-medium text-zinc-200">Governance defaults</h2>
        <p className="mt-1 text-[13.5px] text-zinc-400">These three are required and cannot be turned off.</p>
        <ul className="mt-4 divide-y divide-zinc-800/80 border-y border-zinc-800/80">
          {GOVERNANCE.map((item) => (
            <li key={item.name} className="flex items-center gap-4 py-4">
              <div className="min-w-0 flex-1">
                <p className="text-[14.5px] font-medium text-zinc-100">
                  {item.name} <span className="ml-1 text-[12.5px] font-normal text-zinc-400">{item.policy}</span>
                </p>
                <p className="mt-0.5 text-[13.5px] text-zinc-400">{item.body}</p>
              </div>
              <LockedSwitch label={item.name} />
            </li>
          ))}
        </ul>
      </section>

      <label className="mt-6 flex cursor-pointer items-start gap-3 text-[14px] text-zinc-200">
        <input
          type="checkbox"
          checked={startFresh}
          onChange={(event) => setStartFresh(event.target.checked)}
          className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded accent-emerald-500"
        />
        <span>
          Start fresh (clear prior demo data)
          <span className="mt-0.5 block text-[13.5px] text-zinc-400">
            Clears earlier drops, chat, and tickets so you begin with 0 of 4 connectors attached.
          </span>
        </span>
      </label>

      {error ? (
        <p role="alert" className="mt-5 flex items-start gap-2 text-[14px] text-rose-300">
          <AlertIcon className="mt-0.5 shrink-0" />
          <span>Could not clear the demo data. {error} Try again, or untick “Start fresh” to continue as is.</span>
        </p>
      ) : null}

      <button type="button" onClick={onContinue} disabled={working} className={`${PRIMARY} mt-8`}>
        {working ? <Spinner /> : null}
        {working ? "Clearing demo data…" : "Continue to Connectors"}
        {working ? null : <ArrowRightIcon />}
      </button>
    </div>
  );
}

/* ───────────────────────────── step 3 ───────────────────────────── */

type HealthState =
  | { status: "loading" }
  | { status: "ready"; health: HealthResponse }
  | { status: "error"; error: string };

type SponsorKey = keyof HealthResponse["sponsors"];

const READINESS: Array<{ key: SponsorKey; label: string; ready: string }> = [
  { key: "mongodb", label: "MongoDB Atlas", ready: "Storing drops and the event ledger" },
  { key: "cognee", label: "Cognee Graph", ready: "Graph memory is indexed and answering" },
  { key: "coder", label: "Coder Cloud Zero-Secret Boundary", ready: "Agents are isolated from brokerage keys" },
  { key: "claude", label: "Claude Opus 5.5", ready: "Analyst and Risk Officer are ready to debate" },
  { key: "brokerage", label: "Paper Execution Gate", ready: "Paper fills only, after human approval" },
];

function readinessCopy(entry: SponsorHealthEntry | undefined, ready: string) {
  if (!entry) return { tone: "rose" as const, text: "No status reported." };
  if (entry.state === "live") return { tone: "emerald" as const, text: ready };
  if (entry.state === "error") return { tone: "rose" as const, text: entry.detail || "Reported an error." };
  if (entry.state === "disabled") return { tone: "amber" as const, text: entry.detail || "Turned off for this demo." };
  return {
    tone: "amber" as const,
    text: `Running in ${entry.state} mode. The demo still works end to end.`,
  };
}

type LaunchPhase = "idle" | "signal" | "debate" | "opening" | "error";

function LaunchStep({
  health,
  phase,
  launchError,
  onRecheck,
  onLaunch,
}: {
  health: HealthState;
  phase: LaunchPhase;
  launchError: string | null;
  onRecheck: () => void;
  onLaunch: () => void;
}) {
  const launching = phase === "signal" || phase === "debate" || phase === "opening";
  const progress: Array<{ id: LaunchPhase; label: string }> = [
    { id: "signal", label: "Synthesizing NVDA signal from Cognee memory…" },
    { id: "debate", label: "Analyst & Risk Officer debating in #desk-equities…" },
    { id: "opening", label: "Opening the team chat…" },
  ];
  const order: LaunchPhase[] = ["signal", "debate", "opening"];
  const phaseIndex = order.indexOf(phase);

  return (
    <div className="mx-auto w-full max-w-[640px] px-6 pb-20 pt-14">
      <h1 className="text-[30px] font-semibold leading-tight tracking-[-0.025em] text-zinc-50">
        Your workspace is ready to launch
      </h1>
      <p className="mt-3 text-[15.5px] leading-relaxed text-zinc-400">
        One last check of every system behind the desk, then the agents start their first debate.
      </p>

      <section aria-label="Workspace readiness" className="mt-9 rounded-[14px] border border-zinc-800 bg-[#0d1117] px-6 py-2">
        {health.status === "error" ? (
          <p role="alert" className="flex items-start gap-2 py-5 text-[14px] text-rose-300">
            <AlertIcon className="mt-0.5 shrink-0" />
            <span>
              The readiness check did not finish. {health.error}{" "}
              <button
                type="button"
                onClick={onRecheck}
                className="font-medium text-zinc-100 underline decoration-zinc-600 underline-offset-4 hover:decoration-zinc-300"
              >
                Check again
              </button>
            </span>
          </p>
        ) : (
          <ul className="divide-y divide-zinc-800/80" aria-busy={health.status === "loading"}>
            {READINESS.map((item) => {
              const copy =
                health.status === "ready" ? readinessCopy(health.health.sponsors?.[item.key], item.ready) : null;
              const toneClass =
                copy?.tone === "emerald"
                  ? "bg-emerald-500/15 text-emerald-300"
                  : copy?.tone === "amber"
                    ? "bg-amber-500/15 text-amber-300"
                    : "bg-rose-500/15 text-rose-300";
              return (
                <li key={item.key} className="flex items-center gap-4 py-4">
                  {copy ? (
                    <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${toneClass}`}>
                      {copy.tone === "rose" ? <AlertIcon width={13} height={13} /> : <CheckIcon width={13} height={13} />}
                    </span>
                  ) : (
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center text-zinc-400">
                      <Spinner />
                    </span>
                  )}
                  <div className="min-w-0">
                    <p className="text-[14.5px] font-medium text-zinc-100">{item.label}</p>
                    <p className="mt-0.5 text-[13.5px] text-zinc-400">{copy ? copy.text : "Checking…"}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {launching ? (
        <ol className="mt-8 space-y-3" aria-live="polite">
          {progress.map((item, index) => {
            const done = index < phaseIndex;
            const active = index === phaseIndex;
            if (index > phaseIndex) return null;
            return (
              <li
                key={item.id}
                className={`desk-animate-rise flex items-center gap-3 text-[14.5px] ${done ? "text-zinc-400" : "text-zinc-100"}`}
              >
                {active ? <Spinner className="text-emerald-300" /> : <CheckIcon className="text-emerald-400" />}
                {item.label}
              </li>
            );
          })}
        </ol>
      ) : null}

      {phase === "error" && launchError ? (
        <p role="alert" className="mt-8 flex items-start gap-2 text-[14px] leading-relaxed text-rose-300">
          <AlertIcon className="mt-0.5 shrink-0" />
          <span>The launch stopped before the debate finished. {launchError} Try again, or open the empty workspace.</span>
        </p>
      ) : null}

      <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-4">
        <button type="button" onClick={onLaunch} disabled={launching} className={PRIMARY}>
          {launching ? "Launching…" : phase === "error" ? "Try the launch again" : "Synthesize Signal & Open Team Chat"}
          {launching ? null : <ArrowRightIcon />}
        </button>
        <Link
          href="/app"
          prefetch={false}
          className="text-[14.5px] font-medium text-zinc-200 underline decoration-zinc-700 underline-offset-4 transition-colors hover:text-zinc-50 hover:decoration-zinc-400"
        >
          Open Empty Workspace
        </Link>
      </div>
    </div>
  );
}

/* ───────────────────────────── flow ───────────────────────────── */

export function OnboardingFlow() {
  const router = useRouter();

  const [step, setStep] = useState<Step>(1);
  const [reachable, setReachable] = useState<Step>(1);
  const [startFresh, setStartFresh] = useState(true);
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [connectors, setConnectors] = useState<Record<ConnectorKey, ConnectorState>>(EMPTY_CONNECTORS);
  const connectorsRef = useRef(connectors);
  connectorsRef.current = connectors;
  const [upload, setUpload] = useState<UploadState>({ status: "idle" });
  const [autoRunning, setAutoRunning] = useState(false);
  const [memory, setMemory] = useState<MemoryState>({ status: "idle" });
  const memoryRun = useRef(0);
  /** Bumped on every org reset so in-flight responses from before it are ignored. */
  const epoch = useRef(0);

  const [health, setHealth] = useState<HealthState>({ status: "loading" });
  const [phase, setPhase] = useState<LaunchPhase>("idle");
  const [launchError, setLaunchError] = useState<string | null>(null);

  const connectedKey = ALL_CONNECTORS.filter((key) => connectors[key].status === "connected").join(",");
  const connectedCount = connectedKey ? connectedKey.split(",").length : 0;

  /* Reflect sources that are already attached (e.g. the visitor kept prior demo data). */
  useEffect(() => {
    const startedAt = epoch.current;
    call<{ drops: SanitizedDropDocument[] }>("/api/ingest").then((result) => {
      if (!result.ok || startedAt !== epoch.current || !Array.isArray(result.data.drops)) return;
      setConnectors((previous) => {
        const next = { ...previous };
        for (const key of ALL_CONNECTORS) {
          if (next[key].status !== "idle") continue;
          const drop = result.data.drops.find((candidate) => candidate.sourceType === key && candidate.sanitization);
          if (drop) next[key] = { status: "connected", drop };
        }
        return next;
      });
    });
  }, []);

  const clearOrgState = useCallback(() => {
    epoch.current += 1;
    memoryRun.current += 1;
    setConnectors(EMPTY_CONNECTORS);
    setUpload({ status: "idle" });
    setMemory({ status: "idle" });
    setAutoRunning(false);
    setPhase("idle");
    setLaunchError(null);
  }, []);

  const resetOrg = useCallback(async () => {
    setResetting(true);
    setResetError(null);
    setNotice(null);
    const result = await call<{ ok: true }>("/api/board/reset", { method: "POST" });
    setResetting(false);
    if (!result.ok) {
      setResetError(result.error);
      return false;
    }
    clearOrgState();
    return true;
  }, [clearOrgState]);

  const handleHeaderReset = useCallback(async () => {
    const ok = await resetOrg();
    if (ok) {
      setNotice("Demo org reset. All 4 connectors are Not Connected.");
      setReachable((value) => (value > 2 ? 2 : value));
      setStep((value) => (value === 3 ? 2 : value));
    } else {
      setNotice(null);
    }
  }, [resetOrg]);

  const continueFromOrganization = useCallback(async () => {
    if (startFresh) {
      const ok = await resetOrg();
      if (!ok) return;
    }
    setReachable((value) => (value < 2 ? 2 : value));
    setStep(2);
  }, [resetOrg, startFresh]);

  const attach = useCallback(async (key: ConnectorKey) => {
    const current = connectorsRef.current[key].status;
    if (current === "loading" || current === "connected") return;
    const startedAt = epoch.current;
    setNotice(null);
    setConnectors((previous) => ({ ...previous, [key]: { status: "loading" } }));
    const result = await call<ConnectorIngestResponse>(
      "/api/ingest/connector",
      postJson({ connector: key }),
      90_000
    );
    if (startedAt !== epoch.current) return;
    setConnectors((previous) => ({
      ...previous,
      [key]:
        result.ok && result.data.drop?.sanitization
          ? { status: "connected", drop: result.data.drop, mode: result.data.mode }
          : { status: "error", error: result.ok ? "The source returned no data." : result.error },
    }));
  }, []);

  const attachCore = useCallback(async () => {
    const startedAt = epoch.current;
    setAutoRunning(true);
    for (const key of CORE_CONNECTORS) {
      if (startedAt !== epoch.current) return;
      await attach(key);
    }
    if (startedAt === epoch.current) setAutoRunning(false);
  }, [attach]);

  const uploadFile = useCallback(async (file: File) => {
    const startedAt = epoch.current;
    setUpload({ status: "loading", fileName: file.name });
    const form = new FormData();
    form.append("file", file);
    form.append("sourceType", "file_upload");
    form.append("sourceName", file.name);
    const result = await call<{ drop: SanitizedDropDocument }>("/api/ingest", { method: "POST", body: form }, 90_000);
    if (startedAt !== epoch.current) return;
    setUpload(
      result.ok && result.data.drop?.sanitization
        ? { status: "done", fileName: file.name, drop: result.data.drop }
        : { status: "error", fileName: file.name, error: result.ok ? "The file produced no records." : result.error }
    );
  }, []);

  const runMemoryQuery = useCallback(async () => {
    const run = ++memoryRun.current;
    setMemory({ status: "loading" });
    const result = await call<MemoryQueryResponse>("/api/memory/query", postJson({ query: MEMORY_QUERY }), 60_000);
    if (run !== memoryRun.current) return;
    if (result.ok) {
      setMemory({
        status: "ready",
        result: {
          ...result.data,
          answer: typeof result.data.answer === "string" ? result.data.answer : "",
          nodes: Array.isArray(result.data.nodes) ? result.data.nodes : [],
          edges: Array.isArray(result.data.edges) ? result.data.edges : [],
          citations: Array.isArray(result.data.citations) ? result.data.citations : [],
        },
      });
    } else {
      setMemory({ status: "error", error: result.error });
    }
  }, []);

  /* Ask graph memory how the sources connect once two or more are attached. */
  useEffect(() => {
    if (connectedCount >= 2) {
      void runMemoryQuery();
    } else {
      memoryRun.current += 1;
      setMemory({ status: "idle" });
    }
  }, [connectedKey, connectedCount, runMemoryQuery]);

  const checkHealth = useCallback(async () => {
    setHealth({ status: "loading" });
    const result = await call<HealthResponse>("/api/health");
    setHealth(
      result.ok && result.data.sponsors
        ? { status: "ready", health: result.data }
        : { status: "error", error: result.ok ? "The health report was empty." : result.error }
    );
  }, []);

  useEffect(() => {
    if (step === 3) void checkHealth();
  }, [step, checkHealth]);

  const launch = useCallback(async () => {
    setLaunchError(null);
    setPhase("signal");
    const signal = await call<{ signal: AlphaSignalDocument }>("/api/signals", postJson({ ticker: "NVDA" }), 120_000);
    if (!signal.ok || !signal.data.signal?.signalId) {
      setLaunchError(signal.ok ? "The signal came back without an ID." : signal.error);
      setPhase("error");
      return;
    }
    setPhase("debate");
    const debate = await call<DeliberateResponse>(
      "/api/agents/deliberate",
      postJson({ signalId: signal.data.signal.signalId, channelSlug: "desk-equities" }),
      180_000
    );
    if (!debate.ok) {
      setLaunchError(debate.error);
      setPhase("error");
      return;
    }
    setPhase("opening");
    router.push("/app");
  }, [router]);

  return (
    <div className="flex min-h-full flex-col bg-[#07090d] text-[15px] text-zinc-300">
      <header className="sticky top-0 z-40 border-b border-zinc-800/70 bg-[#07090d]/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 w-full max-w-[1160px] items-center justify-between gap-4 px-6 lg:px-10">
          <Link href="/" className="flex items-center gap-2.5" aria-label="Desk home">
            <DeskMark />
            <span className="text-[17px] font-semibold tracking-[-0.02em] text-zinc-50">Desk</span>
          </Link>

          <Stepper current={step} reachable={reachable} onSelect={setStep} />

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleHeaderReset}
              disabled={resetting}
              className="inline-flex h-9 items-center gap-2 rounded-[10px] px-3 text-[13.5px] font-medium text-zinc-300 transition-colors hover:bg-zinc-900 hover:text-zinc-50 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {resetting ? <Spinner /> : <RefreshIcon />}
              Reset Demo Org
            </button>
            <Link
              href="/app"
              prefetch={false}
              className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-zinc-700 px-3 text-[13.5px] font-medium text-zinc-100 transition-colors hover:border-zinc-500 hover:bg-zinc-900/60"
            >
              Skip to Chat
              <ArrowRightIcon />
            </Link>
          </div>
        </div>
        <p className="sr-only" role="status">
          {notice ?? ""}
        </p>
      </header>

      {notice || (resetError && step !== 1) ? (
        <div className="border-b border-zinc-800/70 bg-[#0d1117]">
          <p
            className={`mx-auto flex w-full max-w-[1160px] items-center gap-2 px-6 py-2.5 text-[13.5px] lg:px-10 ${
              notice ? "text-emerald-300" : "text-rose-300"
            }`}
          >
            {notice ? <CheckIcon className="shrink-0" /> : <AlertIcon className="shrink-0" />}
            {notice ?? `Could not reset the demo org. ${resetError} Select Reset Demo Org to try again.`}
          </p>
        </div>
      ) : null}

      <main className="flex-1">
        {step === 1 ? (
          <OrganizationStep
            startFresh={startFresh}
            setStartFresh={setStartFresh}
            working={resetting}
            error={resetError}
            onContinue={continueFromOrganization}
          />
        ) : null}
        {step === 2 ? (
          <ConnectStep
            connectors={connectors}
            upload={upload}
            memory={memory}
            autoRunning={autoRunning}
            onAttach={attach}
            onAttachCore={attachCore}
            onFile={uploadFile}
            onRetryMemory={runMemoryQuery}
            onContinue={() => {
              setNotice(null);
              setReachable(3);
              setStep(3);
            }}
          />
        ) : null}
        {step === 3 ? (
          <LaunchStep
            health={health}
            phase={phase}
            launchError={launchError}
            onRecheck={checkHealth}
            onLaunch={launch}
          />
        ) : null}
      </main>
    </div>
  );
}
