"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  AlphaSignalDocument,
  BoardChannelDocument,
  BoardChannelSlug,
  BoardMessageDocument,
  ChainVerificationResult,
  HealthResponse,
  SanitizedDropDocument,
  TradeTicketDocument,
} from "@/lib/contracts";
import { DEFAULT_BOARD_CHANNELS, DEFAULT_HUMAN_PM } from "@/lib/contracts";
import { deskApi } from "@/components/desk/api";
import type { AutonomyMandate } from "@/lib/contracts";
import { postAgentChat, targetFromText } from "./agentChat";
import { DEFAULT_MANDATE, autonomyApi, capLabel } from "./autonomyApi";

const POLL_MS = 4_000;

export interface TypingState {
  channelSlug: BoardChannelSlug;
  /** `null` = typing in the channel stream, otherwise inside that thread. */
  parentId: string | null;
}

export interface ChatNotice {
  id: string;
  channelSlug: BoardChannelSlug;
  parentId: string | null;
  tone: "error" | "info";
  text: string;
}

export type ReviewStepStatus = "pending" | "running" | "done" | "skipped" | "error";
export type ReviewKind = "autonomous" | "escalated";

export interface ReviewStep {
  key: string;
  label: string;
  status: ReviewStepStatus;
}

export interface ReviewRun {
  kind: ReviewKind | null;
  running: boolean;
  steps: ReviewStep[];
  detail: string;
  error: string | null;
  /** Final outcome tone once the run settles. */
  outcome: "filled" | "escalated" | null;
}

const IDLE_REVIEW: ReviewRun = { kind: null, running: false, steps: [], detail: "", error: null, outcome: null };

const ESCALATED_STEPS: Array<[string, string]> = [
  ["sources", "Connect sources"],
  ["signal", "Synthesize NVDA signal"],
  ["agents", "Agent deliberation"],
  ["gate", "Exceeds safe limit · escalated to you"],
];

const AUTONOMOUS_STEPS: Array<[string, string]> = [
  ["sources", "Connect sources"],
  ["analyze", "Agents analyzing"],
  ["limits", "Safe limits passed"],
  ["fill", "Autonomous fill"],
];

function byTime(a: BoardMessageDocument, b: BoardMessageDocument) {
  return a.createdAt.localeCompare(b.createdAt);
}

function mergeMessages(server: BoardMessageDocument[], local: BoardMessageDocument[]) {
  const seen = new Set(server.map((m) => m.messageId));
  return [...server, ...local.filter((m) => !seen.has(m.messageId))].sort(byTime);
}

let noticeSeq = 0;

/**
 * All server state for the Slack-like chat workspace: gentle 4s polling (paused while a
 * send or review is in flight, and while Chat is hidden), optimistic human posts, and the
 * live agent reply loop via `POST /api/agents/chat`.
 */
export function useWorkspace(active: boolean) {
  const [loaded, setLoaded] = useState(false);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [channels, setChannels] = useState<BoardChannelDocument[]>(DEFAULT_BOARD_CHANNELS);
  const [serverMessages, setServerMessages] = useState<BoardMessageDocument[]>([]);
  const [localMessages, setLocalMessages] = useState<BoardMessageDocument[]>([]);
  const [tickets, setTickets] = useState<TradeTicketDocument[]>([]);
  const [signals, setSignals] = useState<AlphaSignalDocument[]>([]);
  const [drops, setDrops] = useState<SanitizedDropDocument[]>([]);
  const [verification, setVerification] = useState<ChainVerificationResult | null>(null);
  const [eventCount, setEventCount] = useState(0);
  const [boardError, setBoardError] = useState<string | null>(null);
  const [typing, setTyping] = useState<TypingState[]>([]);
  const [notices, setNotices] = useState<ChatNotice[]>([]);
  const [pendingIds, setPendingIds] = useState<Set<string>>(new Set());
  const [ticketBusy, setTicketBusy] = useState<Record<string, "APPROVED" | "REJECTED" | undefined>>({});
  const [review, setReview] = useState<ReviewRun>(IDLE_REVIEW);
  const [resetting, setResetting] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [mandate, setMandate] = useState<AutonomyMandate>(DEFAULT_MANDATE);
  const [mandateLoaded, setMandateLoaded] = useState(false);
  const [mandateSaving, setMandateSaving] = useState(false);
  const [mandateError, setMandateError] = useState<string | null>(null);

  const inFlight = useRef(0);
  const refreshing = useRef(false);

  const refresh = useCallback(async () => {
    if (refreshing.current) return;
    refreshing.current = true;
    try {
      const [board, ticketRes, signalRes, dropRes, healthRes, events, autonomy] = await Promise.all([
        deskApi.board(),
        deskApi.tickets(),
        deskApi.signals(),
        deskApi.drops(),
        deskApi.health(),
        deskApi.events({ verify: true }),
        autonomyApi.get(),
      ]);
      if (autonomy.ok) {
        setMandate(autonomy.data);
        setMandateLoaded(true);
      }
      if (board.ok) {
        if (board.data.channels.length > 0) setChannels(board.data.channels);
        setServerMessages(board.data.messages);
        // Drop optimistic copies once the server has the real document.
        setLocalMessages((prev) => {
          const ids = new Set(board.data.messages.map((m) => m.messageId));
          const next = prev.filter((m) => !ids.has(m.messageId));
          return next.length === prev.length ? prev : next;
        });
        setBoardError(null);
      } else {
        setBoardError(board.error);
      }
      if (ticketRes.ok) setTickets(ticketRes.data.tickets);
      if (signalRes.ok) setSignals(signalRes.data.signals);
      if (dropRes.ok) setDrops(dropRes.data.drops);
      if (healthRes.ok) setHealth(healthRes.data);
      if (events.ok) {
        setVerification(events.data.verification ?? null);
        setEventCount(events.data.events.length);
      }
      setLoaded(true);
    } finally {
      refreshing.current = false;
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    void refresh();
    const timer = setInterval(() => {
      if (inFlight.current === 0 && document.visibilityState === "visible") void refresh();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [active, refresh]);

  const pushNotice = useCallback((notice: Omit<ChatNotice, "id">) => {
    noticeSeq += 1;
    const id = `notice-${noticeSeq}`;
    setNotices((prev) => [...prev, { ...notice, id }]);
    return id;
  }, []);

  const dismissNotice = useCallback((id: string) => {
    setNotices((prev) => prev.filter((n) => n.id !== id));
  }, []);

  /** Human posts to the board, then the desk agent replies in the same scope (channel or thread). */
  const sendMessage = useCallback(
    async (channelSlug: BoardChannelSlug, text: string, parentId: string | null) => {
      const body = text.trim();
      if (!body) return;
      inFlight.current += 1;
      const tempId = `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const optimistic: BoardMessageDocument = {
        messageId: tempId,
        channelSlug,
        parentId,
        author: DEFAULT_HUMAN_PM,
        body,
        citations: [],
        createdAt: new Date().toISOString(),
      };
      setLocalMessages((prev) => [...prev, optimistic]);
      setPendingIds((prev) => new Set(prev).add(tempId));
      const scope: TypingState = { channelSlug, parentId };
      try {
        const posted = await deskApi.postBoard({ channelSlug, parentId, body });
        setPendingIds((prev) => {
          const next = new Set(prev);
          next.delete(tempId);
          return next;
        });
        if (!posted.ok) {
          setLocalMessages((prev) => prev.filter((m) => m.messageId !== tempId));
          pushNotice({ channelSlug, parentId, tone: "error", text: `Your message wasn't posted: ${posted.error}` });
          return;
        }
        const real = posted.data.message;
        setLocalMessages((prev) => prev.map((m) => (m.messageId === tempId ? real : m)));

        setTyping((prev) => [...prev, scope]);
        const reply = await postAgentChat({
          channelSlug,
          parentId,
          message: body,
          humanMessageId: real.messageId,
          targetAgent: targetFromText(body),
        });
        setTyping((prev) => {
          const index = prev.indexOf(scope);
          return index === -1 ? prev : [...prev.slice(0, index), ...prev.slice(index + 1)];
        });
        if (reply.ok) {
          setLocalMessages((prev) =>
            prev.some((m) => m.messageId === reply.data.reply.messageId) ? prev : [...prev, reply.data.reply]
          );
          const chatTicket = reply.data.ticket;
          if (chatTicket) {
            setTickets((prev) =>
              prev.some((t) => t.ticketId === chatTicket.ticketId)
                ? prev.map((t) => (t.ticketId === chatTicket.ticketId ? chatTicket : t))
                : [...prev, chatTicket]
            );
            setRefreshKey((k) => k + 1);
          }
        } else {
          pushNotice({ channelSlug, parentId, tone: "error", text: reply.error });
        }
      } finally {
        inFlight.current -= 1;
        setTyping((prev) => prev.filter((t) => t !== scope));
        await refresh();
      }
    },
    [pushNotice, refresh]
  );

  const transition = useCallback(
    async (ticket: TradeTicketDocument, decision: "APPROVED" | "REJECTED") => {
      inFlight.current += 1;
      setTicketBusy((prev) => ({ ...prev, [ticket.ticketId]: decision }));
      try {
        const result = await deskApi.transition(ticket.ticketId, {
          eventType: decision,
          rationale:
            decision === "APPROVED"
              ? `Human PM approved ${ticket.orderSpec.side} ${ticket.orderSpec.quantity} ${ticket.ticker} from the chat workspace.`
              : `Human PM rejected ${ticket.orderSpec.side} ${ticket.orderSpec.quantity} ${ticket.ticker} from the chat workspace.`,
        });
        if (!result.ok) {
          pushNotice({
            channelSlug: ticket.channelSlug,
            parentId: null,
            tone: "error",
            text:
              result.status === 403
                ? `Blocked at the human gate: ${result.error}`
                : `${decision === "APPROVED" ? "Approval" : "Rejection"} didn't go through: ${result.error}`,
          });
          return;
        }
        setTickets((prev) => prev.map((t) => (t.ticketId === ticket.ticketId ? result.data.ticket : t)));
        setRefreshKey((k) => k + 1);
      } finally {
        inFlight.current -= 1;
        setTicketBusy((prev) => ({ ...prev, [ticket.ticketId]: undefined }));
        await refresh();
      }
    },
    [pushNotice, refresh]
  );

  /** Connect the seed sources only when nothing is connected yet; returns the NVDA catalyst drop id (if any). */
  const ensureSources = useCallback(
    async (mark: (key: string, status: ReviewStepStatus, detail?: string) => void) => {
      const dropRes = await deskApi.drops();
      const existing = dropRes.ok ? dropRes.data.drops : drops;
      if (existing.length > 0) {
        mark("sources", "skipped");
        return {
          ok: true as const,
          catalystDropId: existing.find((d) => d.sourceType === "market_wire" && d.tickers.includes("NVDA"))?.dropId,
        };
      }
      mark("sources", "running", "Connecting the FIX blotter, firm policy and market wire…");
      let catalystDropId: string | undefined;
      for (const connector of ["ems_fix_blotter", "firm_policy", "market_wire"] as const) {
        const res = await deskApi.connector({ connector, forceFallback: true });
        if (!res.ok) return { ok: false as const, error: `Couldn't connect ${connector.replace(/_/g, " ")}: ${res.error}` };
        if (connector === "market_wire") catalystDropId = res.data.drop.dropId;
      }
      mark("sources", "done");
      return { ok: true as const, catalystDropId };
    },
    [drops]
  );

  /** Builds a step tracker that publishes each change into `review`. */
  const startRun = useCallback((kind: ReviewKind, template: Array<[string, string]>) => {
    const run: ReviewRun = {
      kind,
      running: true,
      steps: template.map(([key, label]) => ({ key, label, status: "pending" })),
      detail: "",
      error: null,
      outcome: null,
    };
    const publish = () => setReview({ ...run, steps: run.steps.map((st) => ({ ...st })) });
    const mark = (key: string, status: ReviewStepStatus, detail?: string) => {
      const step = run.steps.find((st) => st.key === key);
      if (step) step.status = status;
      if (detail !== undefined) run.detail = detail;
      publish();
    };
    const fail = (key: string, error: string) => {
      const step = run.steps.find((st) => st.key === key);
      if (step) step.status = "error";
      run.running = false;
      run.detail = "";
      run.error = error;
      publish();
    };
    const finish = (detail: string, outcome: ReviewRun["outcome"]) => {
      run.running = false;
      run.detail = detail;
      run.outcome = outcome;
      publish();
    };
    publish();
    return { mark, fail, finish };
  }, []);

  /** Escalated block: sources → NVDA signal (reused if active) → deliberation → $231k exceeds the cap → human gate. */
  const runReview = useCallback(async () => {
    // Polling stays on during a run so agent posts land in the stream live.
    if (review.running) return;
    const { mark, fail, finish } = startRun("escalated", ESCALATED_STEPS);
    try {
      const sources = await ensureSources(mark);
      if (!sources.ok) return fail("sources", sources.error);

      mark("signal", "running", "Synthesizing the NVDA signal from Cognee memory…");
      const signalRes = await deskApi.signals();
      let signal = (signalRes.ok ? signalRes.data.signals : signals).find(
        (s) => s.ticker === "NVDA" && s.status === "active"
      );
      if (!signal) {
        const created = await deskApi.createSignal({ ticker: "NVDA", dropId: sources.catalystDropId });
        if (!created.ok) return fail("signal", `Signal synthesis failed: ${created.error}`);
        signal = created.data.signal;
      }
      mark("signal", "done");

      mark("agents", "running", "Equity Analyst and Risk Officer are deliberating in their Coder workspaces…");
      const deliberation = await deskApi.deliberate({
        signalId: signal.signalId,
        ticker: signal.ticker,
        channelSlug: "desk-equities",
      });
      if (!deliberation.ok) return fail("agents", `Deliberation failed: ${deliberation.error}`);
      mark("agents", "done");
      const t = deliberation.data.ticket;
      mark("gate", t.status === "DELIBERATED" || t.status === "PROPOSED" ? "running" : "done");
      finish(
        `${t.orderSpec.side} ${t.orderSpec.quantity.toLocaleString()} ${t.ticker} · $${Math.round(
          t.orderSpec.notionalEstimateUsd
        ).toLocaleString()} is above your ${capLabel(mandate.maxAutoNotionalUsd)} safe limit, so it waits for your approval.`,
        "escalated"
      );
    } finally {
      await refresh();
    }
  }, [ensureSources, mandate.maxAutoNotionalUsd, refresh, review.running, signals, startRun]);

  /** Bounded autonomy: agents analyze, check the PM mandate, and fill within the safe limit with zero clicks. */
  const runAutonomousTrade = useCallback(async () => {
    if (review.running) return;
    const { mark, fail, finish } = startRun("autonomous", AUTONOMOUS_STEPS);
    try {
      const sources = await ensureSources(mark);
      if (!sources.ok) return fail("sources", sources.error);

      mark("analyze", "running", "Equity Analyst and Risk Officer are sizing NVDA inside their Coder workspaces…");
      const res = await autonomyApi.trade({
        scenario: "within_safe_limit",
        ticker: "NVDA",
        side: "BUY",
        quantity: 500,
        channelSlug: "desk-equities",
      });
      if (!res.ok) return fail("analyze", `Autonomous run failed: ${res.error}`);
      mark("analyze", "done");

      const { autonomy, ticket } = res.data;
      setTickets((prev) =>
        prev.some((t) => t.ticketId === ticket.ticketId)
          ? prev.map((t) => (t.ticketId === ticket.ticketId ? ticket : t))
          : [...prev, ticket]
      );
      setRefreshKey((k) => k + 1);

      if (autonomy.decision !== "autonomous_executed") {
        mark("limits", "error");
        finish(`Escalated to you: ${autonomy.reason}`, "escalated");
        return;
      }
      mark("limits", "done");
      const receipt = res.data.receipt ?? ticket.executionReceipt;
      mark("fill", ticket.status === "EXECUTED" ? "done" : "error");
      finish(
        receipt
          ? `Filled ${receipt.filledQty.toLocaleString()} ${ticket.ticker} @ $${receipt.avgFillPrice.toFixed(2)} · $${Math.round(
              receipt.totalNotionalUsd
            ).toLocaleString()} · no human click needed.`
          : `Ticket ${ticket.status.toLowerCase()} within safe limits.`,
        ticket.status === "EXECUTED" ? "filled" : null
      );
    } finally {
      await refresh();
    }
  }, [ensureSources, refresh, review.running, startRun]);

  const updateMandate = useCallback(
    async (patch: { enabled?: boolean; maxAutoNotionalUsd?: number }) => {
      const previous = mandate;
      setMandate((m) => ({ ...m, ...patch }));
      setMandateSaving(true);
      setMandateError(null);
      try {
        const res = await autonomyApi.update(patch);
        if (res.ok) {
          setMandate(res.data);
          setMandateLoaded(true);
        } else {
          setMandate(previous);
          setMandateError(res.error);
        }
        return res.ok;
      } finally {
        setMandateSaving(false);
      }
    },
    [mandate]
  );

  const dismissReview = useCallback(() => setReview(IDLE_REVIEW), []);

  const reset = useCallback(async () => {
    inFlight.current += 1;
    setResetting(true);
    try {
      const res = await deskApi.resetBoard();
      if (res.ok) {
        setServerMessages([]);
        setLocalMessages([]);
        setNotices([]);
        setReview(IDLE_REVIEW);
        setRefreshKey((k) => k + 1);
      }
      return res.ok;
    } finally {
      inFlight.current -= 1;
      setResetting(false);
      await refresh();
    }
  }, [refresh]);

  const messages = useMemo(() => mergeMessages(serverMessages, localMessages), [serverMessages, localMessages]);

  return {
    loaded,
    health,
    channels,
    messages,
    tickets,
    signals,
    drops,
    verification,
    eventCount,
    boardError,
    typing,
    notices,
    dismissNotice,
    pendingIds,
    ticketBusy,
    review,
    resetting,
    refreshKey,
    sendMessage,
    transition,
    runReview,
    runAutonomousTrade,
    dismissReview,
    mandate,
    mandateLoaded,
    mandateSaving,
    mandateError,
    updateMandate,
    reset,
  };
}

export type Workspace = ReturnType<typeof useWorkspace>;
