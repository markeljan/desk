"use client";

import {
  AlertTriangle,
  Bot,
  ChevronRight,
  Database,
  EyeOff,
  FileInput,
  FileSpreadsheet,
  FileUp,
  Globe,
  Inbox,
  Network,
  Newspaper,
  ScrollText,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SanitizedDropDocument, SourceConnectorType, StorageMode } from "@/lib/contracts";
import { fmtInt, fmtMs, fmtTime, prettyJson, shortId, sourceTypeLabel } from "@/components/desk/format";
import { humanizeFlag, splitSanitizedPreview } from "@/components/desk/ingest";
import type { DropFeedProps } from "@/components/desk/types";
import {
  Badge,
  Button,
  cn,
  CopyButton,
  EmptyState,
  Field,
  HashText,
  InlineError,
  Num,
  SectionHeader,
  Skeleton,
  SURFACE_CARD,
  SURFACE_INSET,
  type Tone,
} from "@/components/desk/ui";

const VISIBLE_LIMIT = 8;
const FLASH_MS = 2600;

const SOURCE_ICON: Record<SourceConnectorType, LucideIcon> = {
  ems_fix_blotter: FileSpreadsheet,
  firm_policy: ScrollText,
  market_wire: Newspaper,
  you_news: Globe,
  file_upload: FileUp,
  agent_stream: Bot,
};

function sourceIcon(type: string): LucideIcon {
  return type in SOURCE_ICON ? SOURCE_ICON[type as SourceConnectorType] : Database;
}

/** Findings for one drop, tolerant of partially populated documents. */
function findings(drop: SanitizedDropDocument): { pii: number; flags: string[]; warnings: string[] } {
  const report = drop.sanitization;
  return {
    pii: typeof report?.piiRedactedCount === "number" && report.piiRedactedCount > 0 ? report.piiRedactedCount : 0,
    flags: Array.isArray(report?.promptInjectionFlags) ? report.promptInjectionFlags : [],
    warnings: Array.isArray(report?.warnings) ? report.warnings : [],
  };
}

/* ───────────────────────────── pipeline badge chain ───────────────────────────── */

function StageArrow() {
  return <ChevronRight aria-hidden className="h-3 w-3 shrink-0 text-zinc-700" strokeWidth={2.4} />;
}

function PipelineChain({ drop, storageMode }: { drop: SanitizedDropDocument; storageMode: StorageMode | null }) {
  const { pii, flags } = findings(drop);
  const injections = flags.length;
  const records = drop.sanitization?.normalizedRecordsCount ?? 0;

  const sanitizedTone: Tone = injections > 0 ? "rose" : pii > 0 ? "amber" : "emerald";
  const sanitizedTitle =
    pii > 0 || injections > 0
      ? `Sanitizer findings: ${pii} PII redacted, ${injections} prompt injection${injections === 1 ? "" : "s"} neutralized. Expand to inspect.`
      : "Sanitizer passed: no PII or prompt-injection findings";

  const mongoTone: Tone = storageMode === "mongodb_live" ? "emerald" : storageMode === "memory_fallback" ? "amber" : "zinc";
  const mongoLabel =
    storageMode === "mongodb_live" ? "MongoDB Atlas" : storageMode === "memory_fallback" ? "In-Memory Store" : "MongoDB";

  const sync = drop.memorySync;
  const memoryFailed = sync?.status === "failed";
  const memoryLive = !memoryFailed && sync?.provider === "cognee_live" && sync?.status === "indexed";
  const memoryTone: Tone = memoryFailed ? "rose" : memoryLive ? "cyan" : "amber";
  const memoryLabel = memoryFailed ? "Index Failed" : memoryLive ? "Cognee Indexed" : "Local Graph";

  return (
    <span className="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-1 gap-y-1 pl-[22px]">
      <span className="inline-flex min-w-0 items-center gap-1">
        <Badge tone="zinc" icon={FileInput}>
          Ingested
        </Badge>
        <Num className="shrink-0 text-[10.5px] text-zinc-500">{fmtInt(records)} rec</Num>
      </span>

      <StageArrow />

      <Badge
        tone={sanitizedTone}
        icon={pii > 0 || injections > 0 ? ShieldAlert : ShieldCheck}
        title={sanitizedTitle}
        className={injections > 0 ? "shadow-[0_0_0_1px_rgb(244_63_94/0.18)]" : undefined}
      >
        Sanitized ·{" "}
        {pii > 0 ? (
          <>
            <span className="desk-num">{fmtInt(pii)}</span> PII Redacted
          </>
        ) : null}
        {pii > 0 && injections > 0 ? " | " : null}
        {injections > 0 ? (
          <>
            <span className="desk-num">{fmtInt(injections)}</span> Injection Neutralized
          </>
        ) : null}
        {pii === 0 && injections === 0 ? "Clean" : null}
      </Badge>

      <StageArrow />

      <Badge tone={mongoTone} icon={Database} title={`System of record: ${mongoLabel}`}>
        {mongoLabel}
      </Badge>

      <StageArrow />

      <span className="inline-flex min-w-0 items-center gap-1">
        <Badge
          tone={memoryTone}
          icon={Network}
          title={`Memory sync: ${sync?.provider ?? "unknown"} · ${sync?.status ?? "unknown"} · dataset ${sync?.datasetName ?? "desk_memory"}`}
        >
          {memoryLabel}
        </Badge>
        <Num className="shrink-0 text-[10.5px] text-zinc-500">{fmtMs(sync?.latencyMs)}</Num>
      </span>
    </span>
  );
}

/* ───────────────────────────── expanded inspection ───────────────────────────── */

function DropInspection({
  drop,
  onQueryMemory,
  onSynthesize,
}: {
  drop: SanitizedDropDocument;
  onQueryMemory: (query: string) => void;
  onSynthesize: (drop: SanitizedDropDocument) => void;
}) {
  const [recordsOpen, setRecordsOpen] = useState(false);
  const { pii, flags, warnings } = findings(drop);
  const tickers = Array.isArray(drop.tickers) ? drop.tickers : [];
  const records = Array.isArray(drop.structuredRecords) ? drop.structuredRecords : [];
  const preview = drop.rawPreview || drop.sanitizedText || "";
  const segments = useMemo(() => splitSanitizedPreview(preview), [preview]);
  const clean = pii === 0 && flags.length === 0;

  const memoryQuery = `${tickers.slice(0, 3).join(" ")} ${drop.sourceName ?? ""}`.trim();

  return (
    <div className="desk-animate-fade-in space-y-2 border-t border-zinc-800/80 p-2.5">
      {/* Findings summary */}
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        {clean ? (
          <Badge tone="emerald" icon={ShieldCheck}>
            No PII or injection findings
          </Badge>
        ) : null}
        {pii > 0 ? (
          <Badge tone={flags.length > 0 ? "rose" : "amber"} icon={EyeOff}>
            <span className="desk-num">{fmtInt(pii)}</span> PII value{pii === 1 ? "" : "s"} redacted
          </Badge>
        ) : null}
        {flags.map((flag, index) => (
          <Badge
            key={`${index}-${flag}`}
            tone="rose"
            icon={ShieldAlert}
            plain
            title={`Neutralized prompt-injection pattern: ${flag}`}
          >
            {humanizeFlag(flag)}
          </Badge>
        ))}
      </div>

      {flags.length > 0 ? (
        <p className="text-[11.5px] leading-4 text-rose-200/90">
          <span className="desk-num">{fmtInt(flags.length)}</span> adversarial instruction
          {flags.length === 1 ? " was" : "s were"} neutralized before this drop reached MongoDB or Cognee memory (Policy{" "}
          <span className="desk-num">§3.4</span>).
        </p>
      ) : null}

      {warnings.length > 0 ? (
        <ul className="space-y-0.5">
          {warnings.map((warning, index) => (
            <li
              key={`${index}-${warning}`}
              className="flex min-w-0 items-start gap-1.5 text-[11.5px] leading-4 text-amber-200/90"
            >
              <AlertTriangle aria-hidden className="mt-px h-3 w-3 shrink-0 text-amber-400" />
              <span className="min-w-0 break-words">{warning}</span>
            </li>
          ))}
        </ul>
      ) : null}

      {/* Redacted preview */}
      <div className="min-w-0">
        <div className="flex items-center justify-between gap-2">
          <span className="desk-label">Redacted preview</span>
          {preview.length > 0 ? <CopyButton text={preview} label="Copy preview" showLabel /> : null}
        </div>
        {preview.length > 0 ? (
          <pre
            className={cn(
              SURFACE_INSET,
              "desk-num mt-1 max-h-48 overflow-y-auto overflow-x-hidden whitespace-pre-wrap break-words px-2 py-1.5 text-[11px] leading-4 text-zinc-300"
            )}
          >
            {segments.map((segment, index) =>
              segment.kind === "redacted" ? (
                <mark key={index} className="rounded bg-rose-500/15 px-0.5 font-medium text-rose-300">
                  {segment.text}
                </mark>
              ) : segment.kind === "neutralized" ? (
                <mark key={index} className="rounded bg-amber-500/15 px-0.5 font-medium text-amber-300">
                  {segment.text}
                </mark>
              ) : (
                <span key={index}>{segment.text}</span>
              )
            )}
          </pre>
        ) : (
          <div className={cn(SURFACE_INSET, "mt-1 px-2 py-1.5 text-[11.5px] text-zinc-500")}>No preview available</div>
        )}
      </div>

      {/* Meta grid */}
      <div className="grid grid-cols-3 gap-x-3 gap-y-2">
        <Field label="Drop ID">
          <span className="inline-flex max-w-full items-center gap-0.5">
            <Num className="truncate text-[11.5px] font-normal text-zinc-200" title={drop.dropId}>
              {shortId(drop.dropId, 18)}
            </Num>
            <CopyButton text={drop.dropId} label="Copy drop ID" className="h-5 px-1" />
          </span>
        </Field>
        <Field label="Content SHA-256">
          <HashText value={drop.contentHash} tone="zinc" className="text-zinc-300" />
        </Field>
        <Field label="Dataset">
          <Num className="text-[11.5px] font-normal text-zinc-200">{drop.memorySync?.datasetName || "desk_memory"}</Num>
        </Field>
        <Field label="Submitted by">
          <span className="text-[12px] text-zinc-200" title={drop.submittedBy?.actorId}>
            {drop.submittedBy?.displayName || "Unknown"}
          </span>
        </Field>
        <Field label="Records">
          <Num className="text-[12px] text-zinc-200">{fmtInt(records.length)}</Num>
        </Field>
        <Field label="Synced">
          <Num className="text-[12px] text-zinc-200">{fmtTime(drop.memorySync?.syncedAt)}</Num>
        </Field>
      </div>

      {/* Structured records */}
      {records.length > 0 ? (
        <div className="min-w-0">
          <button
            type="button"
            onClick={() => setRecordsOpen((open) => !open)}
            aria-expanded={recordsOpen}
            className="inline-flex items-center gap-1 rounded text-[11px] font-medium text-zinc-400 transition-colors hover:text-zinc-100"
          >
            <ChevronRight
              aria-hidden
              className={cn("h-3 w-3 transition-transform duration-150", recordsOpen ? "rotate-90" : "")}
              strokeWidth={2.4}
            />
            Structured records
            <Num className="text-zinc-500">({fmtInt(records.length)})</Num>
          </button>
          {recordsOpen ? (
            <div className="mt-1">
              <pre
                className={cn(
                  SURFACE_INSET,
                  "desk-num max-h-40 overflow-y-auto overflow-x-hidden whitespace-pre-wrap break-words px-2 py-1.5 text-[10.5px] leading-4 text-zinc-400"
                )}
              >
                {prettyJson(records.slice(0, 3))}
              </pre>
              {records.length > 3 ? (
                <div className="mt-1 text-[10.5px] text-zinc-600">
                  Showing <span className="desk-num">3</span> of <span className="desk-num">{fmtInt(records.length)}</span>{" "}
                  normalized records
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Actions */}
      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
        <Button
          variant="cyan"
          size="xs"
          icon={Network}
          onClick={() => onQueryMemory(memoryQuery.length > 0 ? memoryQuery : drop.dropId)}
        >
          Query Cognee about this drop
        </Button>
        {tickers.length > 0 ? (
          <Button variant="outline" size="xs" icon={Sparkles} onClick={() => onSynthesize(drop)}>
            Synthesize Alpha Signal
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/* ───────────────────────────── drop card ───────────────────────────── */

interface DropCardProps {
  drop: SanitizedDropDocument;
  storageMode: StorageMode | null;
  expanded: boolean;
  flashing: boolean;
  onToggle: (dropId: string) => void;
  registerRef: (dropId: string, element: HTMLDivElement | null) => void;
  onQueryMemory: (query: string) => void;
  onSynthesize: (drop: SanitizedDropDocument) => void;
}

const DropCard = memo(function DropCard({
  drop,
  storageMode,
  expanded,
  flashing,
  onToggle,
  registerRef,
  onQueryMemory,
  onSynthesize,
}: DropCardProps) {
  const { pii, flags } = findings(drop);
  const flagged = pii > 0 || flags.length > 0;
  const tickers = Array.isArray(drop.tickers) ? drop.tickers : [];
  const Icon = sourceIcon(drop.sourceType);
  const panelId = `drop-panel-${drop.dropId}`;

  return (
    <div
      id={`drop-${drop.dropId}`}
      ref={(element) => {
        registerRef(drop.dropId, element);
      }}
      className={cn(
        SURFACE_CARD,
        "relative min-w-0 scroll-mt-12 overflow-hidden transition-colors duration-150",
        expanded ? "border-zinc-700" : "hover:border-zinc-700",
        flashing ? "desk-animate-flash" : ""
      )}
    >
      {flagged ? <span aria-hidden className="absolute inset-y-0 left-0 z-10 w-0.5 bg-rose-500/70" /> : null}

      <button
        type="button"
        onClick={() => onToggle(drop.dropId)}
        aria-expanded={expanded}
        aria-controls={panelId}
        className="block w-full min-w-0 px-2.5 py-2 text-left focus-visible:-outline-offset-1"
      >
        <span className="flex min-w-0 items-center gap-2">
          <ChevronRight
            aria-hidden
            className={cn(
              "h-3.5 w-3.5 shrink-0 text-zinc-500 transition-transform duration-150",
              expanded ? "rotate-90 text-zinc-300" : ""
            )}
            strokeWidth={2.2}
          />
          <Badge tone="zinc" icon={Icon}>
            {sourceTypeLabel(drop.sourceType)}
          </Badge>
          <span title={drop.sourceName} className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-zinc-100">
            {drop.sourceName || drop.dropId}
          </span>
          {tickers.length > 0 ? (
            <span className="flex shrink-0 items-center gap-1">
              {tickers.slice(0, 4).map((ticker) => (
                <span
                  key={ticker}
                  className="desk-num inline-flex h-[18px] items-center rounded-[4px] border border-zinc-700/80 bg-zinc-800/40 px-1 text-[10px] font-medium leading-none text-zinc-200"
                >
                  {ticker}
                </span>
              ))}
              {tickers.length > 4 ? (
                <span className="desk-num text-[10px] text-zinc-500" title={tickers.slice(4).join(", ")}>
                  +{tickers.length - 4}
                </span>
              ) : null}
            </span>
          ) : null}
          <Num className="shrink-0 text-[11px] text-zinc-500">{fmtTime(drop.createdAt)}</Num>
        </span>

        <PipelineChain drop={drop} storageMode={storageMode} />
      </button>

      {expanded ? (
        <div id={panelId}>
          <DropInspection drop={drop} onQueryMemory={onQueryMemory} onSynthesize={onSynthesize} />
        </div>
      ) : null}
    </div>
  );
});

/* ───────────────────────────── feed ───────────────────────────── */

export function DropFeed({
  drops,
  total,
  loaded,
  storageMode,
  error,
  highlightDropId,
  onQueryMemory,
  onSynthesize,
}: DropFeedProps) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [showAll, setShowAll] = useState(false);
  const [flashId, setFlashId] = useState<string | null>(null);

  const cardRefs = useRef(new Map<string, HTMLDivElement>());
  const handledHighlight = useRef<string | null>(null);

  const sorted = useMemo(() => {
    const list = Array.isArray(drops) ? [...drops] : [];
    list.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
    return list;
  }, [drops]);

  const totals = useMemo(() => {
    let pii = 0;
    let injections = 0;
    for (const drop of sorted) {
      const found = findings(drop);
      pii += found.pii;
      injections += found.flags.length;
    }
    return { pii, injections };
  }, [sorted]);

  const registerRef = useCallback((dropId: string, element: HTMLDivElement | null) => {
    if (element) cardRefs.current.set(dropId, element);
    else cardRefs.current.delete(dropId);
  }, []);

  const toggle = useCallback((dropId: string) => {
    setExpanded((prev) => ({ ...prev, [dropId]: !prev[dropId] }));
  }, []);

  // Reveal + flash a drop that was just ingested or opened from a citation.
  useEffect(() => {
    if (!highlightDropId) {
      handledHighlight.current = null;
      return;
    }
    if (handledHighlight.current === highlightDropId) return;
    const index = sorted.findIndex((drop) => drop.dropId === highlightDropId);
    if (index < 0) return; // not in the feed yet: re-run when the next poll delivers it
    handledHighlight.current = highlightDropId;

    if (index >= VISIBLE_LIMIT) setShowAll(true);
    // Exclusive: the highlighted drop opens, earlier inspections fold away so the feed stays compact.
    setExpanded({ [highlightDropId]: true });
    setFlashId(highlightDropId);
  }, [highlightDropId, sorted]);

  // Clear the flash on its own timer so later polls cannot cancel it. The feed never
  // scrolls itself: ingesting must not pull the connector grid out from under the
  // operator. Explicit "open this drop" jumps are scrolled by the parent pane.
  useEffect(() => {
    if (!flashId) return;
    const clearTimer = setTimeout(() => setFlashId((current) => (current === flashId ? null : current)), FLASH_MS);
    return () => clearTimeout(clearTimer);
  }, [flashId]);

  const visible = showAll ? sorted : sorted.slice(0, VISIBLE_LIMIT);
  const dropCount = Math.max(typeof total === "number" && Number.isFinite(total) ? total : 0, sorted.length);

  return (
    <section className="space-y-2.5">
      <SectionHeader
        index="03"
        icon={Workflow}
        tone="cyan"
        title="Ingested Drops Pipeline"
        subtitle="Sanitized → MongoDB → Cognee"
        right={
          <>
            {totals.pii > 0 || totals.injections > 0 ? (
              <Badge
                tone={totals.injections > 0 ? "rose" : "amber"}
                icon={ShieldAlert}
                title={`${totals.pii} PII values redacted and ${totals.injections} prompt injections neutralized across all drops`}
              >
                <span className="desk-num">{fmtInt(totals.pii)}</span> PII ·{" "}
                <span className="desk-num">{fmtInt(totals.injections)}</span> INJ
              </Badge>
            ) : null}
            <span className="text-[11px] text-zinc-500">
              <Num className="text-zinc-300">{fmtInt(dropCount)}</Num> {dropCount === 1 ? "drop" : "drops"}
            </span>
          </>
        }
      />

      {error ? <InlineError message={`Drop feed unreachable — retrying. ${error}`} /> : null}

      {!loaded ? (
        <div className="space-y-2">
          <Skeleton className="h-[58px] w-full rounded-md" />
          <Skeleton className="h-[58px] w-full rounded-md" />
        </div>
      ) : sorted.length === 0 ? (
        <EmptyState
          icon={Inbox}
          title="No drops ingested yet"
          hint="Sync a connector or drop a file to watch it flow through the sanitizer into MongoDB Atlas and the Cognee graph."
        />
      ) : (
        <div className="space-y-2">
          {visible.map((drop) => (
            <DropCard
              key={drop.dropId}
              drop={drop}
              storageMode={storageMode}
              expanded={expanded[drop.dropId] === true}
              flashing={flashId === drop.dropId}
              onToggle={toggle}
              registerRef={registerRef}
              onQueryMemory={onQueryMemory}
              onSynthesize={onSynthesize}
            />
          ))}

          {sorted.length > VISIBLE_LIMIT ? (
            <div className="flex justify-center">
              <Button variant="ghost" size="xs" onClick={() => setShowAll((all) => !all)}>
                {showAll ? (
                  <>
                    Show latest <span className="desk-num">{VISIBLE_LIMIT}</span>
                  </>
                ) : (
                  <>
                    Show all <span className="desk-num">{fmtInt(sorted.length)}</span>
                  </>
                )}
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}
