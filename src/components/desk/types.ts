import type {
  AlphaSignalDocument,
  BoardChannelDocument,
  BoardChannelSlug,
  BoardMessageDocument,
  ChainVerificationResult,
  ConnectorIngestResponse,
  DeliberateResponse,
  FinancialEventDocument,
  HealthResponse,
  MemoryQueryResponse,
  SanitizedDropDocument,
  StorageMode,
  TicketActionResponse,
  TradeTicketDocument,
} from "@/lib/contracts";

/**
 * Shared UI contracts for the Desk workbench.
 *
 * `DeskWorkbench` owns all server state + actions (via `useDeskController`) and
 * hands each pane the narrow props below. Panes never call `fetch` themselves
 * (the one exception is `AuditDrawer`, which loads its own verified ledger view).
 */

/* ───────────────────────────── busy map ───────────────────────────── */

/**
 * In-flight action flags keyed by a stable string. Read with `busy[key] === true`.
 *
 *   connector:<ConnectorKey>   one-click connector ingest in flight
 *   upload                     multipart file upload in flight
 *   paste                      pasted JSON/text ingest in flight
 *   memory                     Cognee memory query in flight
 *   signal                     alpha signal synthesis in flight
 *   deliberate:<signalId>      desk agents deliberating on that signal
 *   ticket:<ticketId>          Human PM approve/reject transition in flight
 *   post:<channelSlug>         root message post in flight for that channel
 *   post:<parentMessageId>     thread reply post in flight for that thread
 *   reset                      demo replay / seed reset in flight
 *   demo                       "Run Full Demo Flow" sequence in flight
 */
export type BusyMap = Readonly<Record<string, boolean>>;

export const busyKey = {
  connector: (connector: ConnectorKey) => `connector:${connector}`,
  upload: "upload",
  paste: "paste",
  memory: "memory",
  signal: "signal",
  deliberate: (signalId: string) => `deliberate:${signalId}`,
  ticket: (ticketId: string) => `ticket:${ticketId}`,
  post: (channelOrParentId: string) => `post:${channelOrParentId}`,
  reset: "reset",
  demo: "demo",
} as const;

/** True when any `deliberate:*` key is set — desk agents are working right now. */
export function isDeliberating(busy: BusyMap): boolean {
  return Object.keys(busy).some((key) => key.startsWith("deliberate:") && busy[key]);
}

/* ───────────────────────────── connectors ───────────────────────────── */

export type ConnectorKey = "ems_fix_blotter" | "firm_policy" | "market_wire" | "you_news";

export const CONNECTOR_KEYS: readonly ConnectorKey[] = [
  "ems_fix_blotter",
  "firm_policy",
  "market_wire",
  "you_news",
];

/* ───────────────────────────── toasts ───────────────────────────── */

export type ToastTone = "success" | "error" | "warning" | "info";

export interface ToastInput {
  tone: ToastTone;
  title: string;
  detail?: string;
  /** Auto-dismiss delay in ms. Defaults: 4500 (success/info), 7000 (warning/error). */
  durationMs?: number;
}

export interface ToastItem extends ToastInput {
  id: number;
}

/* ───────────────────────────── memory panel ───────────────────────────── */

export interface MemoryPanelState {
  /** The query currently shown in the search box / last executed. */
  query: string;
  loading: boolean;
  result: MemoryQueryResponse | null;
  error: string | null;
  /**
   * Increments every time a query is launched from anywhere (search box, preset
   * pill, board citation chip, drop row). The panel scrolls itself into view
   * when this changes.
   */
  nonce: number;
}

/* ───────────────────────────── demo flow ───────────────────────────── */

export type DemoStepStatus = "pending" | "running" | "done" | "error";

export interface DemoStep {
  key: string;
  label: string;
  status: DemoStepStatus;
}

export interface DemoRunState {
  /** True while the scripted flow is executing. */
  running: boolean;
  /** Empty until the flow has been started at least once since the last reset. */
  steps: DemoStep[];
  /** Set when a step failed; the flow stops there. */
  error: string | null;
  /** True once the flow reached the Human PM approval gate. */
  awaitingApproval: boolean;
}

/* ───────────────────────────── board focus ───────────────────────────── */

/**
 * Cross-pane "look here" request. When `nonce` changes, the board switches to
 * `channelSlug` (handled by the workbench), scrolls the thread / ticket into
 * view and flashes it.
 */
export interface BoardFocus {
  channelSlug: BoardChannelSlug;
  threadRootId?: string;
  ticketId?: string;
  nonce: number;
}

/* ───────────────────────────── server data ───────────────────────────── */

export type EndpointKey = "health" | "drops" | "signals" | "board" | "tickets" | "events";

export interface DeskData {
  health: HealthResponse | null;
  drops: SanitizedDropDocument[];
  dropsTotal: number;
  signals: AlphaSignalDocument[];
  channels: BoardChannelDocument[];
  messages: BoardMessageDocument[];
  tickets: TradeTicketDocument[];
  events: FinancialEventDocument[];
  verification: ChainVerificationResult | null;
  storageMode: StorageMode | null;
  /** True once the first poll round has settled (success or failure). */
  loaded: boolean;
  /** Last error per endpoint; a key is absent while that endpoint is healthy. */
  errors: Partial<Record<EndpointKey, string>>;
}

export type TransitionDecision = "APPROVED" | "REJECTED";

export interface SynthesizeOptions {
  ticker?: string;
  dropId?: string;
  query?: string;
}

/* ───────────────────────────── component props ───────────────────────────── */

export interface TopStatusBarProps {
  health: HealthResponse | null;
  /** Error from the last `/api/health` poll, if it failed. */
  healthError: string | null;
  /** Endpoints (other than health) currently failing, for the "API degraded" hint. */
  degradedEndpoints: EndpointKey[];
  storageMode: StorageMode | null;
  loaded: boolean;
  lastSyncAt: string | null;
  forceFallback: boolean;
  onToggleFallback: (next: boolean) => void;
  onReset: () => void;
  onRunDemo: () => void;
  onOpenAudit: () => void;
  demoRun: DemoRunState;
  busy: BusyMap;
  /** Total Financial Events currently in the ledger. */
  eventCount: number;
  verification: ChainVerificationResult | null;
}

export interface AuditDrawerProps {
  open: boolean;
  /** Ticket to pre-filter on when the drawer opens (`null` = full ledger). */
  ticketId: string | null;
  /** Known tickets, used for the filter control. */
  tickets: TradeTicketDocument[];
  /** Bumped by the workbench whenever the ledger may have changed; refetch on change while open. */
  refreshKey: number;
  onClose: () => void;
}

export interface ConnectorGridProps {
  drops: SanitizedDropDocument[];
  health: HealthResponse | null;
  busy: BusyMap;
  forceFallback: boolean;
  /** Most recent response per connector this session (mode + message feedback). */
  lastConnectorResults: Partial<Record<ConnectorKey, ConnectorIngestResponse>>;
  onRunConnector: (connector: ConnectorKey, query?: string) => Promise<ConnectorIngestResponse | null>;
}

export interface DropUploaderProps {
  busy: BusyMap;
  onUploadFile: (file: File) => Promise<SanitizedDropDocument | null>;
  onIngestPaste: (text: string, sourceName?: string) => Promise<SanitizedDropDocument | null>;
}

export interface DropFeedProps {
  drops: SanitizedDropDocument[];
  total: number;
  loaded: boolean;
  storageMode: StorageMode | null;
  /** Error from the last `/api/ingest` poll, if it failed. */
  error: string | null;
  /** Drop to flash + auto-expand (just ingested, or opened from a citation). */
  highlightDropId: string | null;
  onQueryMemory: (query: string) => void;
  onSynthesize: (drop: SanitizedDropDocument) => void;
}

export interface MemoryGraphPanelProps {
  memory: MemoryPanelState;
  forceFallback: boolean;
  drops: SanitizedDropDocument[];
  onQuery: (query: string) => void;
  /** Reveal a source drop in the pipeline feed (citation / node click). */
  onOpenDrop: (dropId: string) => void;
}

export interface SignalsSectionProps {
  signals: AlphaSignalDocument[];
  drops: SanitizedDropDocument[];
  tickets: TradeTicketDocument[];
  loaded: boolean;
  /** Error from the last `/api/signals` poll, if it failed. */
  error: string | null;
  busy: BusyMap;
  onSynthesize: (opts?: SynthesizeOptions) => Promise<AlphaSignalDocument | null>;
  onSendToAgents: (signal: AlphaSignalDocument) => Promise<DeliberateResponse | null>;
  onQueryMemory: (query: string) => void;
  onOpenDrop: (dropId: string) => void;
  /** Jump to the ticket (and its thread) on the board. */
  onFocusTicket: (ticket: TradeTicketDocument) => void;
}

export interface DataPipelinePaneProps {
  data: DeskData;
  busy: BusyMap;
  forceFallback: boolean;
  memory: MemoryPanelState;
  highlightDropId: string | null;
  lastConnectorResults: Partial<Record<ConnectorKey, ConnectorIngestResponse>>;
  onRunConnector: ConnectorGridProps["onRunConnector"];
  onUploadFile: DropUploaderProps["onUploadFile"];
  onIngestPaste: DropUploaderProps["onIngestPaste"];
  onQueryMemory: (query: string) => void;
  onOpenDrop: (dropId: string) => void;
  onSynthesize: SignalsSectionProps["onSynthesize"];
  onSendToAgents: SignalsSectionProps["onSendToAgents"];
  onFocusTicket: SignalsSectionProps["onFocusTicket"];
}

export interface TradeTicketCardProps {
  ticket: TradeTicketDocument;
  busy: BusyMap;
  /** Flash the card (set briefly after a deliberation or cross-pane jump). */
  highlighted?: boolean;
  /** Collapsed tickets render as a single dense summary row. */
  defaultExpanded?: boolean;
  onTransition: (
    ticketId: string,
    decision: TransitionDecision,
    rationale: string
  ) => Promise<TicketActionResponse | null>;
  onOpenAudit: (ticketId: string) => void;
  /** Scroll to the ticket's deliberation thread, when it has one. */
  onJumpToThread?: (ticket: TradeTicketDocument) => void;
}

export interface DeliberationBoardPaneProps {
  channels: BoardChannelDocument[];
  messages: BoardMessageDocument[];
  tickets: TradeTicketDocument[];
  signals: AlphaSignalDocument[];
  loaded: boolean;
  storageMode: StorageMode | null;
  /** Error from the last `/api/board` or `/api/tickets` poll, if either failed. */
  error: string | null;
  activeChannel: BoardChannelSlug;
  onChannelChange: (slug: BoardChannelSlug) => void;
  /** Unseen message count per channel (always 0 for the active channel). */
  unread: Record<BoardChannelSlug, number>;
  focus: BoardFocus | null;
  /** Desk agents are mid-deliberation: show the live "agents working" indicator. */
  deliberating: boolean;
  busy: BusyMap;
  onPostMessage: (
    channelSlug: BoardChannelSlug,
    body: string,
    parentId: string | null
  ) => Promise<BoardMessageDocument | null>;
  onTransition: TradeTicketCardProps["onTransition"];
  onOpenAudit: (ticketId?: string) => void;
  onQueryMemory: (query: string) => void;
  onOpenDrop: (dropId: string) => void;
}

export interface ToastViewportProps {
  toasts: ToastItem[];
  onDismiss: (id: number) => void;
  /**
   * `board` (default) docks the stack at the bottom-left of the board pane;
   * `left` moves it to the screen's bottom-left, used while the audit drawer
   * covers the right side so toasts never sit on top of the ledger.
   */
  dock?: "board" | "left";
}
