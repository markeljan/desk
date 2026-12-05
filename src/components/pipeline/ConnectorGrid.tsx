"use client";

import {
  ArrowRight,
  Cable,
  Check,
  FileSpreadsheet,
  Globe,
  Newspaper,
  ScrollText,
  Search,
  type LucideIcon,
} from "lucide-react";
import { useMemo, useState } from "react";
import type { ConnectorIngestResponse } from "@/lib/contracts";
import { fmtTimeShort } from "@/components/desk/format";
import { busyKey, CONNECTOR_KEYS, type ConnectorGridProps, type ConnectorKey } from "@/components/desk/types";
import {
  Badge,
  Button,
  cn,
  INPUT_BASE,
  Num,
  ProgressRail,
  SectionHeader,
  Spinner,
  SURFACE_CARD,
  TONE_SOFT,
  type Tone,
} from "@/components/desk/ui";

/* ───────────────────────────── static card copy ───────────────────────────── */

interface ConnectorDef {
  key: ConnectorKey;
  title: string;
  icon: LucideIcon;
}

const CONNECTORS: readonly ConnectorDef[] = [
  { key: "ems_fix_blotter", title: "Sync EMS/FIX Blotter", icon: FileSpreadsheet },
  { key: "firm_policy", title: "Sync Firm Ethos & Risk Policy", icon: ScrollText },
  { key: "market_wire", title: "Drop Catalyst Note", icon: Newspaper },
  { key: "you_news", title: "Pull Live Wire (You.com)", icon: Globe },
];

const MODE_TONE: Record<ConnectorIngestResponse["mode"], Tone> = {
  live: "emerald",
  emulated: "cyan",
  fallback: "amber",
};

const MICRO_ALERT =
  "inline-flex h-[15px] shrink-0 items-center rounded-[3px] border border-rose-500/35 bg-rose-500/10 px-1 text-[9px] font-semibold uppercase leading-none tracking-[0.06em] text-rose-300";

interface ConnectorStat {
  count: number;
  newestAt: string;
}

function emptyStats(): Record<ConnectorKey, ConnectorStat> {
  return {
    ems_fix_blotter: { count: 0, newestAt: "" },
    firm_policy: { count: 0, newestAt: "" },
    market_wire: { count: 0, newestAt: "" },
    you_news: { count: 0, newestAt: "" },
  };
}

function isConnectorKey(value: string): value is ConnectorKey {
  return (CONNECTOR_KEYS as readonly string[]).includes(value);
}

function ConnectorDescription({ connector }: { connector: ConnectorKey }) {
  switch (connector) {
    case "ems_fix_blotter":
      return (
        <>
          Apex Ridge Q4 fills incl. <span className="desk-num text-zinc-200">FIX #88412</span>
        </>
      );
    case "firm_policy":
      return (
        <>
          Policy <span className="desk-num text-zinc-200">§3.1–§3.4</span> risk mandate
        </>
      );
    case "market_wire":
      return (
        <>
          <span className="block">NVDA Blackwell wire</span>
          <span className="mt-1 flex flex-wrap items-center gap-1">
            <span className={MICRO_ALERT}>Mock SSN</span>
            <span className={MICRO_ALERT}>Prompt Injection</span>
          </span>
        </>
      );
    default:
      return <>Live citation-backed market search</>;
  }
}

/* ───────────────────────────── card pieces ───────────────────────────── */

function CardIdentity({
  def,
  tileTone,
  forceFallback,
}: {
  def: ConnectorDef;
  tileTone: Tone;
  forceFallback: boolean;
}) {
  const Icon = def.icon;
  return (
    <>
      <span className="flex min-w-0 items-start gap-2">
        <span
          aria-hidden
          className={cn(
            "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border transition-colors",
            TONE_SOFT[tileTone]
          )}
        >
          <Icon className="h-3.5 w-3.5" strokeWidth={2.1} />
        </span>
        <span className="block min-w-0 flex-1">
          <span className="block break-words text-[12.5px] font-semibold leading-4 text-zinc-100">{def.title}</span>
          <span className="mt-0.5 block break-words text-[11.5px] leading-4 text-zinc-400">
            <ConnectorDescription connector={def.key} />
          </span>
        </span>
      </span>
      <span className="mt-1.5 flex min-w-0 items-center gap-1.5">
        <span className="desk-num truncate text-[10px] leading-none text-zinc-600">{def.key}</span>
        {forceFallback ? (
          <span className="inline-flex h-[14px] shrink-0 items-center rounded-[3px] border border-amber-500/30 bg-amber-500/10 px-1 text-[9px] font-semibold uppercase leading-none tracking-[0.05em] text-amber-300">
            fallback forced
          </span>
        ) : null}
      </span>
    </>
  );
}

function ResultLine({ result }: { result: ConnectorIngestResponse | undefined }) {
  if (!result) return null;
  return (
    <span className="mt-1.5 flex min-w-0 items-center gap-1.5">
      <Badge tone={MODE_TONE[result.mode] ?? "zinc"}>{result.mode}</Badge>
      {result.deduplicated ? <span className="shrink-0 text-[10px] leading-none text-zinc-500">deduplicated</span> : null}
      {result.message ? (
        <span title={result.message} className="min-w-0 truncate text-[10.5px] leading-4 text-zinc-500">
          {result.message}
        </span>
      ) : null}
    </span>
  );
}

function StatusFooter({
  isBusy,
  stat,
  idleAffordance,
}: {
  isBusy: boolean;
  stat: ConnectorStat;
  /** Hover hint on the right edge of whole-card buttons; omitted on the You.com card. */
  idleAffordance: boolean;
}) {
  if (isBusy) {
    return (
      <span className="mt-auto flex min-w-0 items-center gap-1.5 pt-2 text-[11px] font-medium leading-none text-cyan-300">
        <Spinner className="h-3 w-3 text-cyan-400" />
        Ingesting…
      </span>
    );
  }
  if (stat.count > 0) {
    return (
      <span className="mt-auto flex min-w-0 items-center gap-1.5 pt-2 text-[11px] leading-none">
        <Check aria-hidden className="h-3 w-3 shrink-0 text-emerald-400" strokeWidth={2.6} />
        <span className="shrink-0 font-medium text-emerald-300">
          <Num>{stat.count}</Num> synced
        </span>
        <Num className="shrink-0 text-zinc-500" title="Most recent sync">
          {fmtTimeShort(stat.newestAt)}
        </Num>
        {idleAffordance ? (
          <span className="ml-auto inline-flex shrink-0 items-center gap-0.5 text-zinc-600 transition-colors group-hover:text-zinc-300">
            Re-sync
            <ArrowRight aria-hidden className="h-3 w-3" />
          </span>
        ) : null}
      </span>
    );
  }
  return (
    <span className="mt-auto flex min-w-0 items-center gap-1.5 pt-2 text-[11px] leading-none">
      <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-zinc-600" />
      <span className="shrink-0 text-zinc-500">Not synced</span>
      {idleAffordance ? (
        <span className="ml-auto inline-flex shrink-0 items-center gap-0.5 font-medium text-zinc-500 transition-colors group-hover:text-zinc-100">
          Click to sync
          <ArrowRight aria-hidden className="h-3 w-3" />
        </span>
      ) : null}
    </span>
  );
}

/* ───────────────────────────── grid ───────────────────────────── */

export function ConnectorGrid({
  drops,
  health,
  busy,
  forceFallback,
  lastConnectorResults,
  onRunConnector,
}: ConnectorGridProps) {
  const [youQuery, setYouQuery] = useState("");

  const stats = useMemo(() => {
    const next = emptyStats();
    for (const drop of drops ?? []) {
      const source: string = drop.sourceType;
      if (!isConnectorKey(source)) continue;
      const stat = next[source];
      stat.count += 1;
      if (drop.createdAt > stat.newestAt) stat.newestAt = drop.createdAt;
    }
    return next;
  }, [drops]);

  const syncedConnectors = CONNECTOR_KEYS.filter((key) => stats[key].count > 0).length;

  const youState = health?.sponsors?.you?.state;
  const youDegraded = youState === "disabled" || youState === "fallback" || youState === "error";

  const run = (connector: ConnectorKey, query?: string) => {
    if (busy[busyKey.connector(connector)]) return;
    // The workbench resolves to null on failure; guard anyway so a rejection can never surface.
    void Promise.resolve(onRunConnector(connector, query)).catch(() => undefined);
  };

  const pullLiveWire = () => {
    const query = youQuery.trim();
    run("you_news", query.length > 0 ? query : undefined);
  };

  return (
    <section className="space-y-2.5">
      <SectionHeader
        index="01"
        icon={Cable}
        tone="cyan"
        title="Enterprise Connectors"
        subtitle="One-click firm systems → sanitizer → Atlas → Cognee"
        right={
          <span className="text-[11px] text-zinc-500">
            <Num className={syncedConnectors > 0 ? "text-emerald-300" : "text-zinc-300"}>{syncedConnectors}/4</Num> synced
          </span>
        }
      />

      <div className="grid grid-cols-2 gap-2">
        {CONNECTORS.map((def) => {
          const isBusy = busy[busyKey.connector(def.key)] === true;
          const stat = stats[def.key];
          const synced = stat.count > 0;
          const tileTone: Tone = isBusy ? "cyan" : synced ? "emerald" : "zinc";
          const result = lastConnectorResults?.[def.key];

          const shell = cn(
            SURFACE_CARD,
            "group relative flex min-h-[104px] min-w-0 flex-col overflow-hidden transition-colors duration-150",
            isBusy ? "border-cyan-500/40" : "hover:border-zinc-600"
          );

          const accents = (
            <>
              {synced ? <span aria-hidden className="absolute inset-y-0 left-0 w-0.5 bg-emerald-500/70" /> : null}
              {isBusy ? <ProgressRail tone="cyan" className="absolute inset-x-0 bottom-0" /> : null}
            </>
          );

          if (def.key === "you_news") {
            return (
              <div key={def.key} className={shell}>
                <div className="flex min-w-0 flex-1 flex-col p-2.5">
                  <CardIdentity def={def} tileTone={tileTone} forceFallback={forceFallback} />
                  <form
                    className="mt-2 flex min-w-0 items-center gap-1.5"
                    onSubmit={(event) => {
                      event.preventDefault();
                      pullLiveWire();
                    }}
                  >
                    <span className="relative min-w-0 flex-1">
                      <Search
                        aria-hidden
                        className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-zinc-600"
                      />
                      <input
                        type="text"
                        value={youQuery}
                        onChange={(event) => setYouQuery(event.target.value)}
                        placeholder="NVDA Blackwell export controls"
                        aria-label="You.com live wire search query"
                        autoComplete="off"
                        spellCheck={false}
                        maxLength={200}
                        disabled={isBusy}
                        className={cn(INPUT_BASE, "h-7 pl-6")}
                      />
                    </span>
                    <Button type="submit" variant="cyan" size="sm" loading={isBusy} aria-label="Pull live wire from You.com">
                      Pull
                    </Button>
                  </form>
                  {youDegraded ? (
                    <span className="mt-1.5 block text-[10.5px] leading-4 text-amber-300/90">
                      No live key — emulated wire fallback
                    </span>
                  ) : null}
                  <ResultLine result={result} />
                  <StatusFooter isBusy={isBusy} stat={stat} idleAffordance={false} />
                </div>
                {accents}
              </div>
            );
          }

          return (
            <div key={def.key} className={shell}>
              <button
                type="button"
                onClick={() => run(def.key)}
                disabled={isBusy}
                aria-busy={isBusy || undefined}
                aria-label={`${def.title}${synced ? ` — ${stat.count} synced` : ""}`}
                className="flex w-full min-w-0 flex-1 flex-col rounded-md p-2.5 text-left focus-visible:-outline-offset-1 disabled:cursor-progress"
              >
                <CardIdentity def={def} tileTone={tileTone} forceFallback={forceFallback} />
                <ResultLine result={result} />
                <StatusFooter isBusy={isBusy} stat={stat} idleAffordance />
              </button>
              {accents}
            </div>
          );
        })}
      </div>
    </section>
  );
}
