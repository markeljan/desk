"use client";

import { ChevronRight, Database, Network, Plug, ShieldCheck, Sparkles, Workflow, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { fmtInt } from "@/components/desk/format";
import { CONNECTOR_KEYS, type DataPipelinePaneProps } from "@/components/desk/types";
import { cn, Num, SectionHeader, StatusDot, TONE_TEXT, type Tone } from "@/components/desk/ui";
import { ConnectorGrid } from "@/components/pipeline/ConnectorGrid";
import { DropFeed } from "@/components/pipeline/DropFeed";
import { DropUploader } from "@/components/pipeline/DropUploader";
import { MemoryGraphPanel } from "@/components/pipeline/MemoryGraphPanel";
import { SignalsSection } from "@/components/pipeline/SignalsSection";

type SectionKey = "connectors" | "uploader" | "feed" | "memory" | "signals";

interface StageTileProps {
  icon: LucideIcon;
  label: string;
  value: string;
  caption: string;
  tone: Tone;
  live?: boolean;
  onClick: () => void;
}

/** One stage of the pipeline telemetry rail. Doubles as a jump link to its section. */
function StageTile({ icon: Icon, label, value, caption, tone, live = false, onClick }: StageTileProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex min-w-0 flex-1 flex-col gap-0.5 rounded-md border border-zinc-800/80 bg-[#0d1117] px-2 py-1.5 text-left transition-colors hover:border-zinc-700 hover:bg-[#151b23]"
    >
      <span className="flex min-w-0 items-center gap-1">
        <Icon aria-hidden className={cn("h-3 w-3 shrink-0", TONE_TEXT[tone])} strokeWidth={2.2} />
        <span className="desk-label truncate group-hover:text-zinc-400">{label}</span>
      </span>
      <span className="flex min-w-0 items-baseline gap-1.5">
        <Num className="text-[15px] font-semibold leading-5 text-zinc-50">{value}</Num>
        {live ? <StatusDot tone={tone} pulse className="-translate-y-0.5" /> : null}
      </span>
      <span className={cn("truncate text-[10.5px] leading-3", tone === "zinc" ? "text-zinc-500" : TONE_TEXT[tone])}>
        {caption}
      </span>
    </button>
  );
}

function StageArrow() {
  return <ChevronRight aria-hidden className="h-3.5 w-3.5 shrink-0 self-center text-zinc-700" strokeWidth={2} />;
}

/**
 * Left pane — Universal Data Pipeline, Cognee Memory & Alpha Signals.
 * Fixed telemetry header + one independently scrolling column of sections.
 */
export function DataPipelinePane({
  data,
  busy,
  forceFallback,
  memory,
  highlightDropId,
  lastConnectorResults,
  onRunConnector,
  onUploadFile,
  onIngestPaste,
  onQueryMemory,
  onOpenDrop,
  onSynthesize,
  onSendToAgents,
  onFocusTicket,
}: DataPipelinePaneProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const sectionRefs = useRef<Partial<Record<SectionKey, HTMLDivElement | null>>>({});
  const previousSignalCount = useRef<number | null>(null);
  const revealTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const setSectionRef = useCallback(
    (key: SectionKey) => (node: HTMLDivElement | null) => {
      sectionRefs.current[key] = node;
    },
    []
  );

  const jumpTo = useCallback((key: SectionKey) => {
    sectionRefs.current[key]?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, []);

  const telemetry = useMemo(() => {
    let pii = 0;
    let injections = 0;
    let cogneeIndexed = 0;
    let localIndexed = 0;
    let indexFailed = 0;
    const sources = new Set<string>();
    for (const drop of data.drops) {
      pii += drop.sanitization.piiRedactedCount;
      injections += drop.sanitization.promptInjectionFlags.length;
      sources.add(drop.sourceType);
      if (drop.memorySync.status === "failed") indexFailed += 1;
      else if (drop.memorySync.provider === "cognee_live") cogneeIndexed += 1;
      else localIndexed += 1;
    }
    const connectorsSynced = CONNECTOR_KEYS.filter((key) => sources.has(key)).length;
    return { pii, injections, cogneeIndexed, localIndexed, indexFailed, connectorsSynced };
  }, [data.drops]);

  useEffect(
    () => () => {
      if (revealTimer.current) clearTimeout(revealTimer.current);
    },
    []
  );

  // Reveal a freshly synthesized signal (skips the initial load).
  useEffect(() => {
    if (!data.loaded) return;
    const previous = previousSignalCount.current;
    previousSignalCount.current = data.signals.length;
    if (previous !== null && data.signals.length > previous) jumpTo("signals");
  }, [data.loaded, data.signals.length, jumpTo]);

  // Reveal the drop feed when a drop is opened from a citation / graph node / signal chip.
  const openDrop = useCallback(
    (dropId: string) => {
      onOpenDrop(dropId);
      // Let the feed expand the card first, then centre it; fall back to the section top.
      if (revealTimer.current) clearTimeout(revealTimer.current);
      revealTimer.current = setTimeout(() => {
        const card = document.getElementById(`drop-${dropId}`);
        if (card) card.scrollIntoView({ block: "center", behavior: "smooth" });
        else jumpTo("feed");
      }, 90);
    },
    [jumpTo, onOpenDrop]
  );

  const dropCount = Math.max(data.dropsTotal, data.drops.length);
  const sanitizerFindings = telemetry.pii + telemetry.injections;
  const storageTone: Tone =
    data.storageMode === "mongodb_live" ? "emerald" : data.storageMode === "memory_fallback" ? "amber" : "zinc";
  const memoryTone: Tone =
    telemetry.indexFailed > 0
      ? "rose"
      : telemetry.cogneeIndexed > 0
        ? "cyan"
        : telemetry.localIndexed > 0
          ? "amber"
          : "zinc";

  return (
    <section
      aria-label="Universal Data Pipeline"
      className="flex h-full min-h-0 min-w-0 flex-col bg-[#07090d]"
    >
      <header className="shrink-0 space-y-2 border-b border-zinc-800/80 bg-[#0a0d12] px-4 pb-2.5 pt-2.5">
        <SectionHeader
          icon={Workflow}
          tone="cyan"
          title="Universal Data Pipeline"
          subtitle="Any firm data in → sanitized → MongoDB Atlas → Cognee graph → alpha"
        />
        <nav aria-label="Pipeline stages" className="flex min-w-0 items-stretch gap-1">
          <StageTile
            icon={Plug}
            label="Sources"
            value={fmtInt(dropCount)}
            caption={`${telemetry.connectorsSynced}/${CONNECTOR_KEYS.length} connectors`}
            tone={telemetry.connectorsSynced > 0 ? "emerald" : "zinc"}
            onClick={() => jumpTo("connectors")}
          />
          <StageArrow />
          <StageTile
            icon={ShieldCheck}
            label="Sanitizer"
            value={fmtInt(sanitizerFindings)}
            caption={
              sanitizerFindings > 0
                ? `${telemetry.pii} PII · ${telemetry.injections} inj`
                : dropCount > 0
                  ? "all drops clean"
                  : "PII · injection"
            }
            tone={sanitizerFindings > 0 ? "rose" : dropCount > 0 ? "emerald" : "zinc"}
            onClick={() => jumpTo("feed")}
          />
          <StageArrow />
          <StageTile
            icon={Database}
            label="MongoDB"
            value={fmtInt(data.drops.length)}
            caption={
              data.storageMode === "mongodb_live"
                ? "Atlas · live"
                : data.storageMode === "memory_fallback"
                  ? "in-memory fallback"
                  : "data_drops"
            }
            tone={storageTone}
            live={data.storageMode === "mongodb_live"}
            onClick={() => jumpTo("feed")}
          />
          <StageArrow />
          <StageTile
            icon={Network}
            label="Cognee"
            value={fmtInt(telemetry.cogneeIndexed + telemetry.localIndexed)}
            caption={
              telemetry.indexFailed > 0
                ? `${telemetry.indexFailed} index failed`
                : telemetry.cogneeIndexed > 0
                  ? telemetry.localIndexed > 0
                    ? `${telemetry.cogneeIndexed} graph · ${telemetry.localIndexed} local`
                    : "graph indexed"
                  : telemetry.localIndexed > 0
                    ? "local graph fallback"
                    : "graph memory"
            }
            tone={memoryTone}
            live={telemetry.cogneeIndexed > 0}
            onClick={() => jumpTo("memory")}
          />
          <StageArrow />
          <StageTile
            icon={Sparkles}
            label="Alpha"
            value={fmtInt(data.signals.length)}
            caption={`${data.tickets.length} ${data.tickets.length === 1 ? "ticket" : "tickets"}`}
            tone={data.signals.length > 0 ? "emerald" : "zinc"}
            onClick={() => jumpTo("signals")}
          />
        </nav>
      </header>

      <div ref={scrollRef} className="min-h-0 flex-1 space-y-5 overflow-y-auto overflow-x-hidden px-4 pb-8 pt-3.5">
        <div ref={setSectionRef("connectors")} className="scroll-mt-3">
          <ConnectorGrid
            drops={data.drops}
            health={data.health}
            busy={busy}
            forceFallback={forceFallback}
            lastConnectorResults={lastConnectorResults}
            onRunConnector={onRunConnector}
          />
        </div>

        <div ref={setSectionRef("uploader")} className="scroll-mt-3">
          <DropUploader busy={busy} onUploadFile={onUploadFile} onIngestPaste={onIngestPaste} />
        </div>

        <div ref={setSectionRef("feed")} className="scroll-mt-3">
          <DropFeed
            drops={data.drops}
            total={dropCount}
            loaded={data.loaded}
            storageMode={data.storageMode}
            error={data.errors.drops ?? null}
            highlightDropId={highlightDropId}
            onQueryMemory={onQueryMemory}
            onSynthesize={(drop) => {
              void onSynthesize({ dropId: drop.dropId, ticker: drop.tickers[0] });
            }}
          />
        </div>

        <div ref={setSectionRef("memory")} className="scroll-mt-3">
          <MemoryGraphPanel
            memory={memory}
            forceFallback={forceFallback}
            drops={data.drops}
            onQuery={onQueryMemory}
            onOpenDrop={openDrop}
          />
        </div>

        <div ref={setSectionRef("signals")} className="scroll-mt-3">
          <SignalsSection
            signals={data.signals}
            drops={data.drops}
            tickets={data.tickets}
            loaded={data.loaded}
            error={data.errors.signals ?? null}
            busy={busy}
            onSynthesize={onSynthesize}
            onSendToAgents={onSendToAgents}
            onQueryMemory={onQueryMemory}
            onOpenDrop={openDrop}
            onFocusTicket={onFocusTicket}
          />
        </div>
      </div>
    </section>
  );
}

export default DataPipelinePane;
