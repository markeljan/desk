"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_HUMAN_PM } from "@/lib/contracts";
import type {
  AlphaSignalDocument,
  BoardChannelSlug,
  BoardMessageDocument,
  ConnectorIngestResponse,
  DeliberateResponse,
  IngestRequest,
  MemoryQueryResponse,
  SanitizedDropDocument,
  StorageMode,
  TicketActionResponse,
  TradeTicketDocument,
} from "@/lib/contracts";
import { deskApi } from "./api";
import { adapterLabel, fmtPrice, fmtQty, fmtRatioPct, fmtUsd, pluralize, shortId } from "./format";
import { detectFormat, FORMAT_EXTENSION } from "./ingest";
import { useToasts } from "./toast";
import {
  busyKey,
  isDeliberating,
  type BoardFocus,
  type BusyMap,
  type ConnectorKey,
  type DemoRunState,
  type DemoStep,
  type DemoStepStatus,
  type DeskData,
  type EndpointKey,
  type MemoryPanelState,
  type SynthesizeOptions,
  type ToastInput,
  type ToastItem,
  type TransitionDecision,
} from "./types";

/* ───────────────────────────── constants ───────────────────────────── */

const POLL_MS = 4000;
/** Tighter cadence while agents deliberate so their posts land on the board live. */
const POLL_FAST_MS = 1500;
/** Health is polled every Nth data tick. */
const HEALTH_EVERY_N_TICKS = 3;
const HIGHLIGHT_MS = 2600;
const FALLBACK_STORAGE_KEY = "desk.forceFallback";
const MEMORY_QUERY_MAX_CHARS = 400;

const CHANNEL_SLUGS: readonly BoardChannelSlug[] = ["desk-equities", "risk-compliance", "executions"];

const CONNECTOR_TITLE: Record<ConnectorKey, string> = {
  ems_fix_blotter: "EMS/FIX blotter",
  firm_policy: "Firm ethos & risk policy",
  market_wire: "Catalyst note",
  you_news: "You.com live wire",
};

const DEMO_MEMORY_QUERY = "NVDA prior drawdown FIX #88412 and Policy 3.2";

const DEMO_STEPS: ReadonlyArray<{ key: string; label: string }> = [
  { key: "reset", label: "Seed Reset" },
  { key: "fix", label: "EMS/FIX Blotter" },
  { key: "policy", label: "Risk Policy" },
  { key: "wire", label: "Catalyst Wire" },
  { key: "memory", label: "Cognee Recall" },
  { key: "signal", label: "Alpha Signal" },
  { key: "agents", label: "Agent Deliberation" },
  { key: "gate", label: "Human PM Gate" },
];

const EMPTY_DATA: DeskData = {
  health: null,
  drops: [],
  dropsTotal: 0,
  signals: [],
  channels: [],
  messages: [],
  tickets: [],
  events: [],
  verification: null,
  storageMode: null,
  loaded: false,
  errors: {},
};

const EMPTY_MEMORY: MemoryPanelState = { query: "", loading: false, result: null, error: null, nonce: 0 };

const EMPTY_DEMO: DemoRunState = { running: false, steps: [], error: null, awaitingApproval: false };

const ZERO_COUNTS: Record<BoardChannelSlug, number> = { "desk-equities": 0, "risk-compliance": 0, executions: 0 };

/* ───────────────────────────── helpers ───────────────────────────── */

function dropToast(title: string, drop: SanitizedDropDocument, deduplicated: boolean): ToastInput {
  const pii = drop.sanitization.piiRedactedCount;
  const injections = drop.sanitization.promptInjectionFlags.length;
  const indexed =
    drop.memorySync.status === "failed"
      ? "memory index failed"
      : drop.memorySync.provider === "cognee_live"
        ? "indexed in Cognee"
        : "indexed in local graph";
  const records = pluralize(drop.sanitization.normalizedRecordsCount, "record");
  if (pii > 0 || injections > 0) {
    const findings = [
      pii > 0 ? `${pii} PII redacted` : null,
      injections > 0 ? `${pluralize(injections, "prompt injection")} neutralized` : null,
    ]
      .filter(Boolean)
      .join(" · ");
    return {
      tone: injections > 0 ? "warning" : "success",
      title: `${title} sanitized`,
      detail: `${findings} · ${records} · ${indexed}`,
    };
  }
  return {
    tone: "success",
    title: deduplicated ? `${title} already in memory` : `${title} ingested`,
    detail: `${records} · clean · ${indexed}`,
  };
}

interface ActionOptions {
  /** Suppress the success toast (used by the scripted demo flow). Errors always toast. */
  quiet?: boolean;
}

export interface DeskController {
  data: DeskData;
  healthError: string | null;
  degradedEndpoints: EndpointKey[];
  lastSyncAt: string | null;
  busy: BusyMap;
  deliberating: boolean;
  forceFallback: boolean;
  setForceFallback: (next: boolean) => void;
  memory: MemoryPanelState;
  demoRun: DemoRunState;
  highlightDropId: string | null;
  lastConnectorResults: Partial<Record<ConnectorKey, ConnectorIngestResponse>>;
  activeChannel: BoardChannelSlug;
  setActiveChannel: (slug: BoardChannelSlug) => void;
  unread: Record<BoardChannelSlug, number>;
  focus: BoardFocus | null;
  audit: { open: boolean; ticketId: string | null; refreshKey: number };
  openAudit: (ticketId?: string) => void;
  closeAudit: () => void;
  toasts: ToastItem[];
  dismissToast: (id: number) => void;
  refreshAll: () => Promise<void>;
  runConnector: (connector: ConnectorKey, query?: string) => Promise<ConnectorIngestResponse | null>;
  uploadFile: (file: File) => Promise<SanitizedDropDocument | null>;
  ingestPaste: (text: string, sourceName?: string) => Promise<SanitizedDropDocument | null>;
  queryMemory: (query: string) => void;
  openDrop: (dropId: string) => void;
  synthesizeSignal: (opts?: SynthesizeOptions) => Promise<AlphaSignalDocument | null>;
  synthesizeFromDrop: (drop: SanitizedDropDocument) => void;
  sendToAgents: (signal: AlphaSignalDocument) => Promise<DeliberateResponse | null>;
  focusTicket: (ticket: TradeTicketDocument) => void;
  postMessage: (
    channelSlug: BoardChannelSlug,
    body: string,
    parentId: string | null
  ) => Promise<BoardMessageDocument | null>;
  transitionTicket: (
    ticketId: string,
    decision: TransitionDecision,
    rationale: string
  ) => Promise<TicketActionResponse | null>;
  resetDemo: () => Promise<void>;
  runFullDemo: () => Promise<void>;
}

/* ───────────────────────────── controller ───────────────────────────── */

/**
 * Owns every piece of server state and every mutation for the Desk workbench.
 *
 * Resilience contract: nothing in here throws. Each endpoint is polled
 * independently, a failing endpoint is recorded in `data.errors` and retried on
 * the next tick, and action failures surface as toasts and resolve to `null`.
 */
export function useDeskController(): DeskController {
  const { toasts, notify, dismiss } = useToasts();

  const [data, setData] = useState<DeskData>(EMPTY_DATA);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [busy, setBusyState] = useState<Record<string, boolean>>({});
  const [forceFallback, setForceFallbackState] = useState(false);
  const [memory, setMemory] = useState<MemoryPanelState>(EMPTY_MEMORY);
  const [demoRun, setDemoRun] = useState<DemoRunState>(EMPTY_DEMO);
  const [highlightDropId, setHighlightDropId] = useState<string | null>(null);
  const [lastConnectorResults, setLastConnectorResults] = useState<
    Partial<Record<ConnectorKey, ConnectorIngestResponse>>
  >({});
  const [activeChannel, setActiveChannelState] = useState<BoardChannelSlug>("desk-equities");
  const [seenCounts, setSeenCounts] = useState<Record<BoardChannelSlug, number> | null>(null);
  const [focus, setFocus] = useState<BoardFocus | null>(null);
  const [auditOpen, setAuditOpen] = useState(false);
  const [auditTicketId, setAuditTicketId] = useState<string | null>(null);
  const [auditRefreshKey, setAuditRefreshKey] = useState(0);

  const mounted = useRef(false);
  const forceFallbackRef = useRef(false);
  const fastPollRef = useRef(false);
  const snapshots = useRef<Record<string, string>>({});
  const startedSeq = useRef(0);
  const appliedSeq = useRef(0);
  const memorySeq = useRef(0);
  const focusNonce = useRef(0);
  const highlightTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const demoTicketId = useRef<string | null>(null);
  const demoRunning = useRef(false);

  /* ── tiny state utilities ── */

  const setBusy = useCallback((key: string, on: boolean) => {
    setBusyState((prev) => {
      if (on) return prev[key] ? prev : { ...prev, [key]: true };
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }, []);

  /** True when `value` differs from the last value stored under `key`. */
  const changed = useCallback((key: string, value: unknown): boolean => {
    let serialized: string;
    try {
      serialized = JSON.stringify(value) ?? "";
    } catch {
      return true;
    }
    if (snapshots.current[key] === serialized) return false;
    snapshots.current[key] = serialized;
    return true;
  }, []);

  const flashDrop = useCallback((dropId: string) => {
    if (highlightTimer.current) clearTimeout(highlightTimer.current);
    setHighlightDropId(dropId);
    highlightTimer.current = setTimeout(() => {
      if (mounted.current) setHighlightDropId(null);
    }, HIGHLIGHT_MS);
  }, []);

  /* ── polling ── */

  const refresh = useCallback(
    async (includeHealth: boolean): Promise<void> => {
      const seq = ++startedSeq.current;
      const [drops, signals, board, tickets, events, health] = await Promise.all([
        deskApi.drops(),
        deskApi.signals(),
        deskApi.board(),
        deskApi.tickets(),
        deskApi.events({ verify: true }),
        includeHealth ? deskApi.health() : Promise.resolve(null),
      ]);
      // Ignore a round that finished after a newer one already applied.
      if (!mounted.current || seq < appliedSeq.current) return;
      appliedSeq.current = seq;

      const patch: Partial<DeskData> = {};
      const errors: Partial<Record<EndpointKey, string>> = {};
      let storageMode: StorageMode | null = null;

      if (drops.ok) {
        if (changed("drops", drops.data.drops)) patch.drops = drops.data.drops;
        if (changed("dropsTotal", drops.data.total)) patch.dropsTotal = drops.data.total;
        storageMode = drops.data.storageMode;
      } else {
        errors.drops = drops.error;
      }

      if (signals.ok) {
        if (changed("signals", signals.data.signals)) patch.signals = signals.data.signals;
      } else {
        errors.signals = signals.error;
      }

      if (events.ok) {
        if (changed("events", events.data.events)) patch.events = events.data.events;
        const verification = events.data.verification ?? null;
        if (changed("verification", verification)) patch.verification = verification;
        storageMode = events.data.storageMode;
      } else {
        errors.events = events.error;
      }

      if (tickets.ok) {
        if (changed("tickets", tickets.data.tickets)) patch.tickets = tickets.data.tickets;
        storageMode = tickets.data.storageMode;
      } else {
        errors.tickets = tickets.error;
      }

      if (board.ok) {
        if (changed("channels", board.data.channels)) patch.channels = board.data.channels;
        if (changed("messages", board.data.messages)) patch.messages = board.data.messages;
        storageMode = board.data.storageMode;
      } else {
        errors.board = board.error;
      }

      if (health) {
        if (health.ok) {
          if (changed("health", health.data)) patch.health = health.data;
          setHealthError(null);
        } else {
          errors.health = health.error;
          setHealthError(health.error);
        }
      }

      if (storageMode !== null && changed("storageMode", storageMode)) patch.storageMode = storageMode;

      setData((prev) => {
        // Health is only sampled on some ticks: carry its previous error forward otherwise.
        const nextErrors = health || !prev.errors.health ? errors : { ...errors, health: prev.errors.health };
        const errorsChanged = JSON.stringify(prev.errors) !== JSON.stringify(nextErrors);
        if (Object.keys(patch).length === 0 && prev.loaded && !errorsChanged) return prev;
        return { ...prev, ...patch, loaded: true, errors: errorsChanged ? nextErrors : prev.errors };
      });

      if (drops.ok || signals.ok || board.ok || tickets.ok || events.ok) {
        setLastSyncAt(new Date().toISOString());
      }
    },
    [changed]
  );

  const refreshAll = useCallback(() => refresh(true), [refresh]);

  useEffect(() => {
    mounted.current = true;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let tick = 0;

    const loop = async () => {
      if (cancelled) return;
      // Skip background tabs after the first load; resume instantly on focus.
      if (tick === 0 || !document.hidden) {
        await refresh(tick % HEALTH_EVERY_N_TICKS === 0);
      }
      tick += 1;
      if (cancelled) return;
      timer = setTimeout(loop, fastPollRef.current ? POLL_FAST_MS : POLL_MS);
    };

    const onVisible = () => {
      if (!document.hidden) void refresh(true);
    };

    void loop();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      mounted.current = false;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

  useEffect(
    () => () => {
      if (highlightTimer.current) clearTimeout(highlightTimer.current);
    },
    []
  );

  /* ── safe fallback toggle (persisted after mount: no hydration mismatch) ── */

  useEffect(() => {
    try {
      if (window.localStorage.getItem(FALLBACK_STORAGE_KEY) === "1") {
        forceFallbackRef.current = true;
        setForceFallbackState(true);
      }
    } catch {
      /* storage unavailable: keep the default */
    }
  }, []);

  const setForceFallback = useCallback(
    (next: boolean) => {
      forceFallbackRef.current = next;
      setForceFallbackState(next);
      try {
        window.localStorage.setItem(FALLBACK_STORAGE_KEY, next ? "1" : "0");
      } catch {
        /* storage unavailable */
      }
      notify(
        next
          ? {
              tone: "warning",
              title: "Safe Fallback forced",
              detail: "Interactive actions now use deterministic adapters (local graph, scripted agents).",
              durationMs: 4500,
            }
          : { tone: "info", title: "Live adapters restored", detail: "Actions use live integrations where available." }
      );
    },
    [notify]
  );

  /* ── derived: channel counts + unread ── */

  const channelCounts = useMemo(() => {
    const counts = { ...ZERO_COUNTS };
    for (const message of data.messages) counts[message.channelSlug] += 1;
    return counts;
  }, [data.messages]);

  useEffect(() => {
    if (!data.loaded) return;
    setSeenCounts((prev) => {
      // First load: everything already on the board counts as seen.
      if (prev === null) return { ...channelCounts };
      let next = prev;
      for (const slug of CHANNEL_SLUGS) {
        const target = slug === activeChannel ? channelCounts[slug] : Math.min(prev[slug], channelCounts[slug]);
        if (target !== next[slug]) {
          if (next === prev) next = { ...prev };
          next[slug] = target;
        }
      }
      return next;
    });
  }, [data.loaded, channelCounts, activeChannel]);

  const unread = useMemo(() => {
    const result = { ...ZERO_COUNTS };
    if (seenCounts === null) return result;
    for (const slug of CHANNEL_SLUGS) {
      result[slug] = slug === activeChannel ? 0 : Math.max(0, channelCounts[slug] - seenCounts[slug]);
    }
    return result;
  }, [seenCounts, channelCounts, activeChannel]);

  const setActiveChannel = useCallback((slug: BoardChannelSlug) => {
    setActiveChannelState(slug);
  }, []);

  /* ── derived: ledger signature drives the audit drawer refetch ── */

  const ledgerSignature = useMemo(() => {
    const last = data.events.length > 0 ? data.events[data.events.length - 1] : null;
    return `${data.events.length}:${last ? last.eventHash : ""}:${data.verification ? String(data.verification.valid) : "-"}`;
  }, [data.events, data.verification]);

  useEffect(() => {
    setAuditRefreshKey((key) => key + 1);
  }, [ledgerSignature]);

  const openAudit = useCallback((ticketId?: string) => {
    setAuditTicketId(ticketId ?? null);
    setAuditOpen(true);
  }, []);

  const closeAudit = useCallback(() => setAuditOpen(false), []);

  /* ── derived: fast polling while agents work ── */

  const deliberating = isDeliberating(busy);
  useEffect(() => {
    fastPollRef.current = deliberating;
  }, [deliberating]);

  const degradedEndpoints = useMemo(
    () => (Object.keys(data.errors) as EndpointKey[]).filter((key) => key !== "health"),
    [data.errors]
  );

  /* ── focus helpers ── */

  const focusBoard = useCallback((target: Omit<BoardFocus, "nonce">) => {
    setActiveChannelState(target.channelSlug);
    setFocus({ ...target, nonce: ++focusNonce.current });
  }, []);

  const focusTicket = useCallback(
    (ticket: TradeTicketDocument) => {
      focusBoard({
        channelSlug: ticket.channelSlug,
        threadRootId: ticket.threadRootMessageId,
        ticketId: ticket.ticketId,
      });
    },
    [focusBoard]
  );

  const openDrop = useCallback(
    (dropId: string) => {
      if (dropId) flashDrop(dropId);
    },
    [flashDrop]
  );

  /* ── actions: ingest ── */

  const runConnectorInternal = useCallback(
    async (connector: ConnectorKey, query: string | undefined, opts: ActionOptions = {}) => {
      const key = busyKey.connector(connector);
      setBusy(key, true);
      try {
        const trimmed = query?.trim();
        const result = await deskApi.connector({
          connector,
          query: trimmed ? trimmed : undefined,
          forceFallback: forceFallbackRef.current,
        });
        if (!result.ok) {
          notify({ tone: "error", title: `${CONNECTOR_TITLE[connector]} sync failed`, detail: result.error });
          return null;
        }
        setLastConnectorResults((prev) => ({ ...prev, [connector]: result.data }));
        await refresh(false);
        flashDrop(result.data.drop.dropId);
        if (!opts.quiet) {
          notify(dropToast(CONNECTOR_TITLE[connector], result.data.drop, result.data.deduplicated === true));
        }
        return result.data;
      } finally {
        setBusy(key, false);
      }
    },
    [flashDrop, notify, refresh, setBusy]
  );

  const runConnector = useCallback(
    (connector: ConnectorKey, query?: string) => runConnectorInternal(connector, query),
    [runConnectorInternal]
  );

  const uploadFile = useCallback(
    async (file: File) => {
      setBusy(busyKey.upload, true);
      try {
        const result = await deskApi.ingestFile(file, "file_upload", file.name);
        if (!result.ok) {
          notify({ tone: "error", title: `Upload failed: ${file.name}`, detail: result.error });
          return null;
        }
        await refresh(false);
        flashDrop(result.data.drop.dropId);
        notify(dropToast(file.name, result.data.drop, result.data.deduplicated));
        return result.data.drop;
      } finally {
        setBusy(busyKey.upload, false);
      }
    },
    [flashDrop, notify, refresh, setBusy]
  );

  const ingestPaste = useCallback(
    async (text: string, sourceName?: string) => {
      const trimmed = text.trim();
      if (trimmed.length === 0) return null;
      setBusy(busyKey.paste, true);
      try {
        const format = detectFormat(trimmed);
        let rawPayload: IngestRequest["rawPayload"] = trimmed;
        if (format === "json") {
          try {
            const parsed: unknown = JSON.parse(trimmed);
            const isRecord = (value: unknown): value is Record<string, unknown> =>
              typeof value === "object" && value !== null && !Array.isArray(value);
            if (isRecord(parsed)) rawPayload = parsed;
            else if (Array.isArray(parsed) && parsed.length > 0 && parsed.every(isRecord)) rawPayload = parsed;
          } catch {
            /* keep the raw string */
          }
        }
        const stamp = new Date().toISOString().slice(11, 19).replace(/:/g, "");
        const name = sourceName?.trim() || `paste-${stamp}.${FORMAT_EXTENSION[format]}`;
        const result = await deskApi.ingestJson({
          sourceType: "file_upload",
          sourceName: name,
          format,
          rawPayload,
          submittedBy: DEFAULT_HUMAN_PM,
          metadata: { origin: "desk_ui_paste" },
        });
        if (!result.ok) {
          notify({ tone: "error", title: "Paste ingest failed", detail: result.error });
          return null;
        }
        await refresh(false);
        flashDrop(result.data.drop.dropId);
        notify(dropToast(name, result.data.drop, result.data.deduplicated));
        return result.data.drop;
      } finally {
        setBusy(busyKey.paste, false);
      }
    },
    [flashDrop, notify, refresh, setBusy]
  );

  /* ── actions: memory ── */

  const queryMemoryInternal = useCallback(
    async (query: string, opts: ActionOptions = {}): Promise<MemoryQueryResponse | null> => {
      const trimmed = query.trim().slice(0, MEMORY_QUERY_MAX_CHARS);
      if (trimmed.length === 0) return null;
      const seq = ++memorySeq.current;
      setMemory((prev) => ({ ...prev, query: trimmed, loading: true, error: null, nonce: prev.nonce + 1 }));
      setBusy(busyKey.memory, true);
      const result = await deskApi.memoryQuery({
        query: trimmed,
        topK: 6,
        forceFallback: forceFallbackRef.current,
      });
      // A newer query superseded this one: let it own the panel state.
      if (seq !== memorySeq.current || !mounted.current) return result.ok ? result.data : null;
      setBusy(busyKey.memory, false);
      if (!result.ok) {
        setMemory((prev) => ({ ...prev, loading: false, error: result.error }));
        if (!opts.quiet) notify({ tone: "error", title: "Memory graph query failed", detail: result.error });
        return null;
      }
      setMemory((prev) => ({ ...prev, loading: false, result: result.data, error: null }));
      return result.data;
    },
    [notify, setBusy]
  );

  const queryMemory = useCallback(
    (query: string) => {
      void queryMemoryInternal(query);
    },
    [queryMemoryInternal]
  );

  /* ── actions: signals + agents ── */

  const synthesizeInternal = useCallback(
    async (synth: SynthesizeOptions = {}, opts: ActionOptions = {}) => {
      setBusy(busyKey.signal, true);
      try {
        const result = await deskApi.createSignal({
          dropId: synth.dropId,
          ticker: synth.ticker,
          query: synth.query,
          forceFallback: forceFallbackRef.current,
        });
        if (!result.ok) {
          notify({ tone: "error", title: "Signal synthesis failed", detail: result.error });
          return null;
        }
        await refresh(false);
        if (!opts.quiet) {
          const signal = result.data.signal;
          notify({
            tone: "success",
            title: `${signal.ticker} ${signal.direction} signal synthesized`,
            detail: `${fmtRatioPct(signal.conviction)} conviction · ${
              signal.llmMode === "claude_live" ? "Claude live" : "deterministic fallback"
            } · ${signal.memoryMode === "cognee_live" ? "Cognee recall" : "local graph recall"}`,
          });
        }
        return result.data.signal;
      } finally {
        setBusy(busyKey.signal, false);
      }
    },
    [notify, refresh, setBusy]
  );

  const synthesizeSignal = useCallback(
    (opts?: SynthesizeOptions) => synthesizeInternal(opts),
    [synthesizeInternal]
  );

  const synthesizeFromDrop = useCallback(
    (drop: SanitizedDropDocument) => {
      void synthesizeInternal({ dropId: drop.dropId, ticker: drop.tickers[0] });
    },
    [synthesizeInternal]
  );

  const sendToAgentsInternal = useCallback(
    async (signal: AlphaSignalDocument, opts: ActionOptions = {}) => {
      const key = busyKey.deliberate(signal.signalId);
      setActiveChannelState("desk-equities");
      setBusy(key, true);
      try {
        const result = await deskApi.deliberate({
          signalId: signal.signalId,
          ticker: signal.ticker,
          channelSlug: "desk-equities",
          forceFallback: forceFallbackRef.current,
        });
        if (!result.ok) {
          notify({ tone: "error", title: "Desk agent deliberation failed", detail: result.error });
          return null;
        }
        await refresh(false);
        const { ticket, messages } = result.data;
        const rootMessage = messages.find((message) => message.parentId === null);
        focusBoard({
          channelSlug: ticket.channelSlug,
          threadRootId: ticket.threadRootMessageId ?? rootMessage?.messageId,
          ticketId: ticket.ticketId,
        });
        if (!opts.quiet) {
          notify({
            tone: "success",
            title: `Ticket ${shortId(ticket.ticketId, 14)} ${ticket.status.toLowerCase()} by desk agents`,
            detail: `${ticket.orderSpec.side} ${fmtQty(ticket.orderSpec.quantity)} ${ticket.ticker} · ${fmtUsd(
              ticket.orderSpec.notionalEstimateUsd
            )} · awaiting Human PM approval (Policy §3.3)`,
            durationMs: 6500,
          });
        }
        return result.data;
      } finally {
        setBusy(key, false);
      }
    },
    [focusBoard, notify, refresh, setBusy]
  );

  const sendToAgents = useCallback(
    (signal: AlphaSignalDocument) => sendToAgentsInternal(signal),
    [sendToAgentsInternal]
  );

  /* ── actions: board + human gate ── */

  const postMessage = useCallback(
    async (channelSlug: BoardChannelSlug, body: string, parentId: string | null) => {
      const text = body.trim();
      if (text.length === 0) return null;
      const key = busyKey.post(parentId ?? channelSlug);
      setBusy(key, true);
      try {
        const result = await deskApi.postBoard({ channelSlug, parentId, body: text });
        if (!result.ok) {
          notify({ tone: "error", title: "Message not posted", detail: result.error });
          return null;
        }
        await refresh(false);
        return result.data.message;
      } finally {
        setBusy(key, false);
      }
    },
    [notify, refresh, setBusy]
  );

  const transitionTicket = useCallback(
    async (ticketId: string, decision: TransitionDecision, rationale: string) => {
      const key = busyKey.ticket(ticketId);
      setBusy(key, true);
      try {
        const result = await deskApi.transition(ticketId, {
          eventType: decision,
          rationale: rationale.trim() || `Human PM ${decision.toLowerCase()}.`,
        });
        if (!result.ok) {
          notify({
            tone: "error",
            title:
              result.status === 403
                ? "Blocked at the human gate (403)"
                : `Ticket ${decision === "APPROVED" ? "approval" : "rejection"} failed`,
            detail: result.code ? `${result.error} [${result.code}]` : result.error,
          });
          return null;
        }
        await refresh(false);
        const { ticket } = result.data;
        const receipt = result.data.receipt ?? ticket.executionReceipt;
        if (decision === "REJECTED") {
          notify({
            tone: "warning",
            title: `Ticket ${shortId(ticketId, 14)} rejected`,
            detail: "No order was sent to the brokerage adapter. REJECTED event appended to the ledger.",
          });
        } else if (ticket.status === "EXECUTION_FAILED") {
          notify({
            tone: "error",
            title: `Execution failed for ${shortId(ticketId, 14)}`,
            detail: "Approval was recorded, but the brokerage adapter reported a failure. Inspect the ledger.",
          });
        } else if (receipt) {
          notify({
            tone: "success",
            title: `${receipt.status} · ${ticket.orderSpec.side} ${fmtQty(receipt.filledQty)} ${ticket.ticker} @ ${fmtPrice(
              receipt.avgFillPrice
            )}`,
            detail: `${adapterLabel(receipt.adapterName)} · ${fmtUsd(receipt.totalNotionalUsd)} · APPROVED → EXECUTED hash-chained`,
            durationMs: 7000,
          });
        } else {
          notify({
            tone: "success",
            title: `Ticket ${shortId(ticketId, 14)} approved`,
            detail: "APPROVED event appended to the ledger.",
          });
        }
        return result.data;
      } finally {
        setBusy(key, false);
      }
    },
    [notify, refresh, setBusy]
  );

  /* ── actions: demo reset + scripted flow ── */

  const clearSessionState = useCallback(() => {
    memorySeq.current += 1;
    setMemory((prev) => ({ ...EMPTY_MEMORY, nonce: prev.nonce }));
    setBusy(busyKey.memory, false);
    setLastConnectorResults({});
    setHighlightDropId(null);
    setFocus(null);
    setSeenCounts({ ...ZERO_COUNTS });
    setActiveChannelState("desk-equities");
    demoTicketId.current = null;
  }, [setBusy]);

  const resetInternal = useCallback(
    async (opts: ActionOptions = {}): Promise<boolean> => {
      setBusy(busyKey.reset, true);
      try {
        const result = await deskApi.resetBoard();
        if (!result.ok) {
          notify({ tone: "error", title: "Demo reset failed", detail: result.error });
          return false;
        }
        clearSessionState();
        await refresh(true);
        if (!opts.quiet) {
          notify({
            tone: "info",
            title: "Demo state reset",
            detail: `Board, tickets, ledger and drops cleared · ${
              result.data.storageMode === "mongodb_live" ? "MongoDB Atlas" : "in-memory store"
            }`,
          });
        }
        return true;
      } finally {
        setBusy(busyKey.reset, false);
      }
    },
    [clearSessionState, notify, refresh, setBusy]
  );

  const resetDemo = useCallback(async () => {
    if (demoRunning.current) return;
    setDemoRun(EMPTY_DEMO);
    await resetInternal();
  }, [resetInternal]);

  const runFullDemo = useCallback(async () => {
    if (demoRunning.current) return;
    demoRunning.current = true;
    setBusy(busyKey.demo, true);

    const steps: DemoStep[] = DEMO_STEPS.map((step) => ({ ...step, status: "pending" }));
    const publish = (patch: Partial<DemoRunState> = {}) => {
      if (!mounted.current) return;
      setDemoRun((prev) => ({ ...prev, running: true, error: null, awaitingApproval: false, ...patch, steps: steps.map((s) => ({ ...s })) }));
    };
    const mark = (key: string, status: DemoStepStatus) => {
      const step = steps.find((s) => s.key === key);
      if (step) step.status = status;
      publish();
    };
    const fail = (key: string, message: string) => {
      const step = steps.find((s) => s.key === key);
      if (step) step.status = "error";
      publish({ running: false, error: message });
    };

    try {
      publish();

      mark("reset", "running");
      if (!(await resetInternal({ quiet: true }))) return fail("reset", "Seed reset failed");
      mark("reset", "done");

      const connectorSteps: Array<[string, ConnectorKey]> = [
        ["fix", "ems_fix_blotter"],
        ["policy", "firm_policy"],
        ["wire", "market_wire"],
      ];
      let catalystDropId: string | undefined;
      for (const [key, connector] of connectorSteps) {
        mark(key, "running");
        const ingested = await runConnectorInternal(connector, undefined, { quiet: true });
        if (!ingested) return fail(key, `${CONNECTOR_TITLE[connector]} sync failed`);
        if (connector === "market_wire") catalystDropId = ingested.drop.dropId;
        mark(key, "done");
      }

      // Memory recall is illustrative: a failure is shown but does not stop the flow.
      mark("memory", "running");
      const recall = await queryMemoryInternal(DEMO_MEMORY_QUERY, { quiet: true });
      mark("memory", recall ? "done" : "error");

      mark("signal", "running");
      const signal = await synthesizeInternal({ ticker: "NVDA", dropId: catalystDropId }, { quiet: true });
      if (!signal) return fail("signal", "Signal synthesis failed");
      mark("signal", "done");

      mark("agents", "running");
      const deliberation = await sendToAgentsInternal(signal, { quiet: true });
      if (!deliberation) return fail("agents", "Agent deliberation failed");
      mark("agents", "done");

      demoTicketId.current = deliberation.ticket.ticketId;
      const atGate = deliberation.ticket.status === "DELIBERATED" || deliberation.ticket.status === "PROPOSED";
      const gate = steps.find((s) => s.key === "gate");
      if (gate) gate.status = atGate ? "running" : "done";
      publish({ running: false, awaitingApproval: atGate });
      notify({
        tone: "success",
        title: "Demo flow staged to the human gate",
        detail: `Ticket ${shortId(deliberation.ticket.ticketId, 14)} is ${deliberation.ticket.status}. Approve & Execute on the board to finish.`,
        durationMs: 8000,
      });
    } finally {
      demoRunning.current = false;
      setBusy(busyKey.demo, false);
      setDemoRun((prev) => (prev.running ? { ...prev, running: false } : prev));
    }
  }, [notify, queryMemoryInternal, resetInternal, runConnectorInternal, sendToAgentsInternal, setBusy, synthesizeInternal]);

  // Close out the scripted flow once the human decides on the demo ticket.
  useEffect(() => {
    if (!demoRun.awaitingApproval || !demoTicketId.current) return;
    const ticket = data.tickets.find((candidate) => candidate.ticketId === demoTicketId.current);
    if (!ticket || ticket.status === "DELIBERATED" || ticket.status === "PROPOSED") return;
    const settled: DemoStepStatus = ticket.status === "EXECUTION_FAILED" ? "error" : "done";
    setDemoRun((prev) => ({
      ...prev,
      awaitingApproval: false,
      steps: prev.steps.map((step) => (step.key === "gate" ? { ...step, status: settled } : step)),
    }));
  }, [data.tickets, demoRun.awaitingApproval]);

  return {
    data,
    healthError,
    degradedEndpoints,
    lastSyncAt,
    busy,
    deliberating,
    forceFallback,
    setForceFallback,
    memory,
    demoRun,
    highlightDropId,
    lastConnectorResults,
    activeChannel,
    setActiveChannel,
    unread,
    focus,
    audit: { open: auditOpen, ticketId: auditTicketId, refreshKey: auditRefreshKey },
    openAudit,
    closeAudit,
    toasts,
    dismissToast: dismiss,
    refreshAll,
    runConnector,
    uploadFile,
    ingestPaste,
    queryMemory,
    openDrop,
    synthesizeSignal,
    synthesizeFromDrop,
    sendToAgents,
    focusTicket,
    postMessage,
    transitionTicket,
    resetDemo,
    runFullDemo,
  };
}
