import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Force the transparent in-memory store + paper venue for deterministic tests.
process.env.MONGODB_URI = "";
process.env.DEMO_FALLBACK_ENABLED = "true";
process.env.BROKERAGE_ADAPTER = "paper_deterministic";

import {
  DEFAULT_HUMAN_PM,
  EQUITY_ANALYST_ACTOR,
  RISK_OFFICER_ACTOR,
  SYSTEM_ACTOR,
  type ActorIdentity,
  type FinancialEventDocument,
  type OrderSpec,
} from "@/lib/contracts";
import { getCollections, getDbMode, resetCollectionsForDemo } from "@/lib/db/mongo";
import {
  ForbiddenActorError,
  InvalidTransitionError,
  LedgerIntegrityError,
  TicketNotFoundError,
} from "@/lib/ledger/errors";
import { GENESIS_HASH, canonicalJson, computeEventHash, verifyEventChain } from "@/lib/ledger/hash";
import { assertActorAuthorizedForTransition } from "@/lib/ledger/state-machine";
import { listFinancialEvents, proposeTradeTicket, transitionTradeTicket } from "@/lib/ledger/service";
import {
  BrokerageAuthorizationError,
  PaperDeterministicAdapter,
  RobinhoodMcpAdapter,
  getBrokerageAdapter,
  getPaperReferenceQuote,
} from "@/lib/brokerage";
import { claimTask, completeTask, listChannelsAndMessages, postBoardMessage } from "@/lib/board/service";
import { POST as transitionRoute } from "@/app/api/tickets/[ticketId]/transition/route";
import { GET as eventsRoute } from "@/app/api/events/route";

const HUMAN_ANALYST: ActorIdentity = {
  actorId: "human:junior-analyst",
  displayName: "Junior Analyst",
  kind: "human",
  role: "analyst",
};

const NVDA_ORDER: OrderSpec = {
  ticker: "NVDA",
  side: "BUY",
  quantity: 120,
  orderType: "MARKET",
  notionalEstimateUsd: 17_340,
  timeInForce: "DAY",
  stopLossPrice: 137.25,
};

function proposal(overrides: Partial<Parameters<typeof proposeTradeTicket>[0]> = {}) {
  return {
    actor: EQUITY_ANALYST_ACTOR,
    orderSpec: NVDA_ORDER,
    rationale: "Export-control relief catalyst; Cognee recall shows prior drawdown resolved within policy limits.",
    policyChecks: [{ ruleId: "POLICY-3.2-SINGLE-NAME-CAP", passed: true, detail: "1.7% of NAV < 5% cap" }],
    provenance: {
      signalId: "sig_test_nvda",
      sourceDropIds: ["drop_fix_q4", "drop_policy"],
      boardMessageIds: ["msg_root"],
      cogneeQuery: "NVDA export headline drawdown history",
      cogneeCitations: ["FIX #88412"],
    },
    channelSlug: "desk-equities" as const,
    ...overrides,
  };
}

async function proposeAndDeliberate() {
  const proposed = await proposeTradeTicket(proposal());
  const deliberated = await transitionTradeTicket(proposed.ticket.ticketId, {
    eventType: "DELIBERATED",
    actor: RISK_OFFICER_ACTOR,
    rationale: "Policy §3.2 satisfied after trimming size; stop tightened given FIX #88412 drawdown.",
    orderSpec: { quantity: 100, stopLossPrice: 139.5 },
    provenance: { boardMessageIds: ["msg_risk_reply"] },
  });
  return { ticketId: proposed.ticket.ticketId, proposed, deliberated };
}

function callTransitionRoute(ticketId: string, body: unknown) {
  return transitionRoute(
    new Request(`http://localhost:3000/api/tickets/${ticketId}/transition`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ ticketId }) }
  );
}

async function storedEvents(ticketId?: string): Promise<FinancialEventDocument[]> {
  const collections = await getCollections();
  return collections.financial_events.find(ticketId ? { ticketId } : {}, { sort: { sequence: 1 } });
}

let warnSpy: ReturnType<typeof vi.spyOn>;

beforeAll(async () => {
  await getCollections();
});

beforeEach(async () => {
  warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  await resetCollectionsForDemo();
});

afterEach(() => {
  warnSpy.mockRestore();
});

describe("storage: transparent in-memory fallback", () => {
  it("reports memory_fallback with the exact reason when MONGODB_URI is unset", async () => {
    const mode = await getDbMode();
    expect(mode.mode).toBe("memory_fallback");
    expect(mode.detail).toContain("MONGODB_URI is not set");
  });

  it("resetCollectionsForDemo clears ledger/board state and re-seeds the three channels", async () => {
    await proposeTradeTicket(proposal());
    await postBoardMessage({ channelSlug: "desk-equities", author: DEFAULT_HUMAN_PM, body: "hello desk" });
    await resetCollectionsForDemo();
    const collections = await getCollections();
    expect(await collections.trade_tickets.countDocuments({})).toBe(0);
    expect(await collections.financial_events.countDocuments({})).toBe(0);
    expect(await collections.board_messages.countDocuments({})).toBe(0);
    const board = await listChannelsAndMessages();
    expect(board.channels.map((c) => c.slug)).toEqual(["desk-equities", "risk-compliance", "executions"]);
  });
});

describe("hash: canonical SHA-256", () => {
  it("serializes deterministically regardless of key order and ignores _id / eventHash", () => {
    expect(canonicalJson({ b: 1, a: { d: [2, { z: 1, y: 2 }], c: "x" } })).toBe(
      '{"a":{"c":"x","d":[2,{"y":2,"z":1}]},"b":1}'
    );
    const payload = { eventId: "fevt_1", ticketId: "tkt_1", sequence: 1, rationale: "r" };
    const reordered = { rationale: "r", sequence: 1, ticketId: "tkt_1", eventId: "fevt_1" };
    const hash = computeEventHash(payload as never);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(computeEventHash(reordered as never)).toBe(hash);
    expect(computeEventHash({ ...payload, _id: "abc", eventHash: "zzz" } as never)).toBe(hash);
  });
});

describe("ledger: happy path PROPOSED -> DELIBERATED -> APPROVED -> EXECUTED", () => {
  it("chains four immutable events, executes on the paper venue, and verifies the chain", async () => {
    const { ticketId, proposed, deliberated } = await proposeAndDeliberate();

    expect(ticketId).toMatch(/^tkt_/);
    expect(proposed.event.eventType).toBe("PROPOSED");
    expect(proposed.event.sequence).toBe(1);
    expect(proposed.event.prevEventHash).toBe(GENESIS_HASH);
    expect(proposed.event.eventId).toMatch(/^fevt_/);
    expect(proposed.storageMode).toBe("memory_fallback");

    expect(deliberated.event.sequence).toBe(2);
    expect(deliberated.event.prevEventHash).toBe(proposed.event.eventHash);
    expect(deliberated.ticket.status).toBe("DELIBERATED");
    expect(deliberated.ticket.orderSpec.quantity).toBe(100);
    expect(deliberated.ticket.orderSpec.notionalEstimateUsd).toBe(14_450);
    expect(deliberated.ticket.deliberatedBy?.actorId).toBe(RISK_OFFICER_ACTOR.actorId);
    expect(deliberated.ticket.provenance.boardMessageIds).toEqual(["msg_root", "msg_risk_reply"]);

    const approved = await transitionTradeTicket(ticketId, {
      eventType: "APPROVED",
      actor: DEFAULT_HUMAN_PM,
      rationale: "PM approves within mandate.",
    });

    expect(approved.event.eventType).toBe("APPROVED");
    expect(approved.event.sequence).toBe(3);
    expect(approved.event.prevEventHash).toBe(deliberated.event.eventHash);
    expect(approved.executionEvent?.eventType).toBe("EXECUTED");
    expect(approved.executionEvent?.sequence).toBe(4);
    expect(approved.executionEvent?.actor.kind).toBe("system");
    expect(approved.executionEvent?.prevEventHash).toBe(approved.event.eventHash);

    // Deterministic paper receipt: NVDA 144.50 + 2 bps = 144.53, 100 shares.
    expect(approved.receipt).toMatchObject({
      adapterName: "paper_deterministic",
      status: "FILLED",
      filledQty: 100,
      avgFillPrice: 144.53,
      totalNotionalUsd: 14_453,
    });
    expect(approved.receipt?.externalOrderId).toMatch(/^PAPER-[0-9A-F]{16}$/);
    expect(approved.executionEvent?.executionReceipt).toEqual(approved.receipt);

    expect(approved.ticket.status).toBe("EXECUTED");
    expect(approved.ticket.eventCount).toBe(4);
    expect(approved.ticket.approvedBy?.actorId).toBe(DEFAULT_HUMAN_PM.actorId);
    expect(approved.ticket.latestEventHash).toBe(approved.executionEvent?.eventHash);
    expect(approved.ticket.executionReceipt?.externalOrderId).toBe(approved.receipt?.externalOrderId);

    const events = await storedEvents(ticketId);
    expect(events.map((e) => e.eventType)).toEqual(["PROPOSED", "DELIBERATED", "APPROVED", "EXECUTED"]);
    const verification = verifyEventChain(events);
    expect(verification).toMatchObject({ valid: true, checkedCount: 4, brokenEventIds: [] });

    const viaService = await listFinancialEvents({ ticketId, verify: true });
    expect(viaService.verification).toMatchObject({ valid: true, checkedCount: 4, brokenEventIds: [] });

    // Execution summary lands in #executions.
    const executions = await listChannelsAndMessages("executions");
    expect(executions.messages).toHaveLength(1);
    expect(executions.messages[0].body).toContain("EXECUTED");
    expect(executions.messages[0].body).toContain(approved.receipt!.externalOrderId);
    expect(executions.messages[0].attachedTicketId).toBe(ticketId);
  });

  it("the transition route returns 200 TicketActionResponse for legal transitions", async () => {
    const { ticket } = await proposeTradeTicket(proposal());
    const res = await callTransitionRoute(ticket.ticketId, {
      eventType: "DELIBERATED",
      actor: RISK_OFFICER_ACTOR,
      rationale: "Within policy.",
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ticket.status).toBe("DELIBERATED");
    expect(body.event.sequence).toBe(2);
    expect(body.storageMode).toBe("memory_fallback");
  });

  it("autoExecuteOnApprove=false stops at APPROVED; only the system runner may then record EXECUTED", async () => {
    const { ticketId } = await proposeAndDeliberate();
    const approved = await transitionTradeTicket(ticketId, {
      eventType: "APPROVED",
      actor: DEFAULT_HUMAN_PM,
      rationale: "Approve, execute later.",
      autoExecuteOnApprove: false,
    });
    expect(approved.ticket.status).toBe("APPROVED");
    expect(approved.executionEvent).toBeUndefined();

    await expect(
      transitionTradeTicket(ticketId, { eventType: "EXECUTED", actor: DEFAULT_HUMAN_PM, rationale: "PM self-executes" })
    ).rejects.toBeInstanceOf(ForbiddenActorError);

    const executed = await transitionTradeTicket(ticketId, {
      eventType: "EXECUTED",
      actor: SYSTEM_ACTOR,
      rationale: "Control-plane runner",
    });
    expect(executed.event.eventType).toBe("EXECUTED");
    expect(executed.receipt?.status).toBe("FILLED");
    expect(verifyEventChain(await storedEvents(ticketId))).toMatchObject({ valid: true, checkedCount: 4 });
  });
});

describe("guardrail: coder_agent may never APPROVE or EXECUTE (403 FORBIDDEN_ACTOR)", () => {
  it("service throws ForbiddenActorError when a coder_agent attempts APPROVED, writes nothing, and logs compliance", async () => {
    const { ticketId } = await proposeAndDeliberate();
    const attempt = transitionTradeTicket(ticketId, {
      eventType: "APPROVED",
      actor: EQUITY_ANALYST_ACTOR,
      rationale: "Agent tries to self-approve",
    });
    await expect(attempt).rejects.toBeInstanceOf(ForbiddenActorError);
    await expect(attempt).rejects.toMatchObject({ status: 403, code: "FORBIDDEN_ACTOR" });

    const events = await storedEvents(ticketId);
    expect(events).toHaveLength(2);
    expect(events[1].eventType).toBe("DELIBERATED");
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("[desk:compliance] BLOCKED APPROVED"), expect.any(String));

    const compliance = await listChannelsAndMessages("risk-compliance");
    expect(compliance.messages.some((m) => m.body.includes("BLOCKED APPROVED") && m.attachedTicketId === ticketId)).toBe(true);
  });

  it("service throws ForbiddenActorError when a coder_agent attempts EXECUTED on an APPROVED ticket", async () => {
    const { ticketId } = await proposeAndDeliberate();
    await transitionTradeTicket(ticketId, {
      eventType: "APPROVED",
      actor: DEFAULT_HUMAN_PM,
      rationale: "Approve only",
      autoExecuteOnApprove: false,
    });
    await expect(
      transitionTradeTicket(ticketId, {
        eventType: "EXECUTED",
        actor: RISK_OFFICER_ACTOR,
        rationale: "Agent tries to execute",
      })
    ).rejects.toMatchObject({ name: "ForbiddenActorError", status: 403, code: "FORBIDDEN_ACTOR" });
    expect(await storedEvents(ticketId)).toHaveLength(3);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("[desk:compliance] BLOCKED EXECUTED"), expect.any(String));
  });

  it("route handler returns HTTP 403 { code: FORBIDDEN_ACTOR } for coder_agent APPROVED", async () => {
    const { ticketId } = await proposeAndDeliberate();
    const res = await callTransitionRoute(ticketId, {
      eventType: "APPROVED",
      actor: EQUITY_ANALYST_ACTOR,
      rationale: "Agent self-approval via API",
    });
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.code).toBe("FORBIDDEN_ACTOR");
    expect(typeof body.error).toBe("string");
    expect(await storedEvents(ticketId)).toHaveLength(2);
  });

  it("route handler returns HTTP 403 { code: FORBIDDEN_ACTOR } for coder_agent EXECUTED", async () => {
    const { ticketId } = await proposeAndDeliberate();
    await transitionTradeTicket(ticketId, {
      eventType: "APPROVED",
      actor: DEFAULT_HUMAN_PM,
      rationale: "Approve only",
      autoExecuteOnApprove: false,
    });
    const res = await callTransitionRoute(ticketId, {
      eventType: "EXECUTED",
      actor: EQUITY_ANALYST_ACTOR,
      rationale: "Agent execution via API",
    });
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body).toMatchObject({ code: "FORBIDDEN_ACTOR" });
    expect(body.error).toContain("EXECUTED");
    expect(await storedEvents(ticketId)).toHaveLength(3);
  });

  it("security check precedes state checks: coder_agent EXECUTED on a PROPOSED ticket is 403, not 409", async () => {
    const { ticket } = await proposeTradeTicket(proposal());
    const res = await callTransitionRoute(ticket.ticketId, {
      eventType: "EXECUTED",
      actor: EQUITY_ANALYST_ACTOR,
      rationale: "Skip the line",
    });
    expect(res.status).toBe(403);
  });

  it("only human PMs approve / finally reject; only the system records executions", () => {
    expect(() => assertActorAuthorizedForTransition("APPROVED", DEFAULT_HUMAN_PM)).not.toThrow();
    expect(() => assertActorAuthorizedForTransition("APPROVED", HUMAN_ANALYST)).toThrow(ForbiddenActorError);
    expect(() => assertActorAuthorizedForTransition("APPROVED", SYSTEM_ACTOR)).toThrow(ForbiddenActorError);
    expect(() => assertActorAuthorizedForTransition("EXECUTED", EQUITY_ANALYST_ACTOR)).toThrow(ForbiddenActorError);
    expect(() => assertActorAuthorizedForTransition("EXECUTION_FAILED", RISK_OFFICER_ACTOR)).toThrow(ForbiddenActorError);
    expect(() => assertActorAuthorizedForTransition("EXECUTED", DEFAULT_HUMAN_PM)).toThrow(ForbiddenActorError);
    expect(() => assertActorAuthorizedForTransition("EXECUTED", SYSTEM_ACTOR)).not.toThrow();
    expect(() =>
      assertActorAuthorizedForTransition("EXECUTED", SYSTEM_ACTOR, {
        latestEvent: { eventId: "fevt_x", eventType: "APPROVED", actor: RISK_OFFICER_ACTOR },
      })
    ).toThrow(ForbiddenActorError);
    expect(() =>
      assertActorAuthorizedForTransition("REJECTED", RISK_OFFICER_ACTOR, { fromStatus: "PROPOSED" })
    ).not.toThrow();
    expect(() =>
      assertActorAuthorizedForTransition("REJECTED", RISK_OFFICER_ACTOR, { fromStatus: "DELIBERATED" })
    ).toThrow(ForbiddenActorError);
    expect(() => assertActorAuthorizedForTransition("DELIBERATED", RISK_OFFICER_ACTOR)).not.toThrow();
  });
});

describe("state machine: illegal transitions are rejected (409)", () => {
  it("rejects jumping PROPOSED -> APPROVED even for a human PM", async () => {
    const { ticket } = await proposeTradeTicket(proposal());
    const attempt = transitionTradeTicket(ticket.ticketId, {
      eventType: "APPROVED",
      actor: DEFAULT_HUMAN_PM,
      rationale: "Skip deliberation",
    });
    await expect(attempt).rejects.toBeInstanceOf(InvalidTransitionError);
    await expect(attempt).rejects.toMatchObject({ status: 409, code: "INVALID_TRANSITION" });
    expect(await storedEvents(ticket.ticketId)).toHaveLength(1);

    const res = await callTransitionRoute(ticket.ticketId, {
      eventType: "APPROVED",
      actor: DEFAULT_HUMAN_PM,
      rationale: "Skip deliberation via API",
    });
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("INVALID_TRANSITION");
  });

  it("rejects any transition after REJECTED (terminal)", async () => {
    const { ticketId } = await proposeAndDeliberate();
    const rejected = await transitionTradeTicket(ticketId, {
      eventType: "REJECTED",
      actor: DEFAULT_HUMAN_PM,
      rationale: "PM declines",
    });
    expect(rejected.ticket.status).toBe("REJECTED");
    await expect(
      transitionTradeTicket(ticketId, { eventType: "APPROVED", actor: DEFAULT_HUMAN_PM, rationale: "Changed mind" })
    ).rejects.toBeInstanceOf(InvalidTransitionError);
    await expect(
      transitionTradeTicket(ticketId, { eventType: "DELIBERATED", actor: RISK_OFFICER_ACTOR, rationale: "Re-open" })
    ).rejects.toBeInstanceOf(InvalidTransitionError);
    expect(verifyEventChain(await storedEvents(ticketId))).toMatchObject({ valid: true, checkedCount: 3 });
  });

  it("rejects transitions after EXECUTED and returns 404 for unknown tickets", async () => {
    const { ticketId } = await proposeAndDeliberate();
    await transitionTradeTicket(ticketId, { eventType: "APPROVED", actor: DEFAULT_HUMAN_PM, rationale: "Go" });
    await expect(
      transitionTradeTicket(ticketId, { eventType: "REJECTED", actor: DEFAULT_HUMAN_PM, rationale: "Too late" })
    ).rejects.toBeInstanceOf(InvalidTransitionError);

    await expect(
      transitionTradeTicket("tkt_missing", { eventType: "DELIBERATED", actor: RISK_OFFICER_ACTOR, rationale: "?" })
    ).rejects.toBeInstanceOf(TicketNotFoundError);
    const res = await callTransitionRoute("tkt_missing", {
      eventType: "DELIBERATED",
      actor: RISK_OFFICER_ACTOR,
      rationale: "?",
    });
    expect(res.status).toBe(404);
  });

  it("returns 400 for malformed transition bodies", async () => {
    const res = await callTransitionRoute("tkt_any", { eventType: "TELEPORTED", actor: DEFAULT_HUMAN_PM });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("VALIDATION_ERROR");
  });
});

describe("hash chain: tamper detection", () => {
  async function executedChain() {
    const { ticketId } = await proposeAndDeliberate();
    await transitionTradeTicket(ticketId, { eventType: "APPROVED", actor: DEFAULT_HUMAN_PM, rationale: "Go" });
    const events = await storedEvents(ticketId);
    expect(verifyEventChain(events).valid).toBe(true);
    return { ticketId, events };
  }

  it("detects a mutated quantity", async () => {
    const { events } = await executedChain();
    const tampered = structuredClone(events);
    tampered[2].orderSpec.quantity = 10_000;
    const result = verifyEventChain(tampered);
    expect(result.valid).toBe(false);
    expect(result.checkedCount).toBe(4);
    expect(result.brokenEventIds).toEqual([tampered[2].eventId]);
    expect(result.detail).toContain("eventHash mismatch");
  });

  it("detects a mutated rationale written directly into the stored ledger (and the API reports it)", async () => {
    const { ticketId, events } = await executedChain();
    const target = events[1];
    const collections = await getCollections();
    await collections.financial_events.updateOne(
      { eventId: target.eventId },
      { $set: { rationale: "Risk officer approved 10x size (forged)" } }
    );

    const result = verifyEventChain(await storedEvents(ticketId));
    expect(result.valid).toBe(false);
    expect(result.brokenEventIds).toContain(target.eventId);

    const res = await eventsRoute(new Request(`http://localhost:3000/api/events?ticketId=${ticketId}&verify=true`));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.events).toHaveLength(4);
    expect(body.verification.valid).toBe(false);
    expect(body.verification.brokenEventIds).toContain(target.eventId);
  });

  it("detects tampering of other covered fields (actor, receipt, policy checks, timestamp)", async () => {
    const { events } = await executedChain();
    const mutations: Array<(e: FinancialEventDocument[]) => number> = [
      (e) => ((e[2].actor = { ...e[2].actor, kind: "coder_agent" }), 2),
      (e) => ((e[3].executionReceipt!.avgFillPrice = 1), 3),
      (e) => ((e[1].policyChecks = []), 1),
      (e) => ((e[0].timestamp = "2020-01-01T00:00:00.000Z"), 0),
    ];
    for (const mutate of mutations) {
      const copy = structuredClone(events);
      const index = mutate(copy);
      const result = verifyEventChain(copy);
      expect(result.valid).toBe(false);
      expect(result.brokenEventIds).toContain(copy[index].eventId);
    }
  });

  it("detects a forger who re-hashes the edited event (link to the next event breaks) and a deleted event", async () => {
    const { events } = await executedChain();
    const rehashed = structuredClone(events);
    rehashed[1].orderSpec.quantity = 5_000;
    rehashed[1].eventHash = computeEventHash(rehashed[1]);
    const result = verifyEventChain(rehashed);
    expect(result.valid).toBe(false);
    expect(result.brokenEventIds).toContain(rehashed[2].eventId);

    const gap = structuredClone(events).filter((e) => e.sequence !== 2);
    const gapResult = verifyEventChain(gap);
    expect(gapResult.valid).toBe(false);
    expect(gapResult.brokenEventIds).toContain(events[2].eventId);
  });

  it("refuses to append onto a tampered chain (409 LEDGER_INTEGRITY_VIOLATION)", async () => {
    const { ticket } = await proposeTradeTicket(proposal());
    const collections = await getCollections();
    await collections.financial_events.updateOne(
      { ticketId: ticket.ticketId, sequence: 1 },
      { $set: { rationale: "forged" } }
    );
    await expect(
      transitionTradeTicket(ticket.ticketId, { eventType: "DELIBERATED", actor: RISK_OFFICER_ACTOR, rationale: "ok" })
    ).rejects.toBeInstanceOf(LedgerIntegrityError);
  });
});

describe("brokerage adapters", () => {
  const approval = { ticketId: "tkt_x", approvalEventId: "fevt_approval", orderSpec: NVDA_ORDER };

  it("getBrokerageAdapter defaults to the paper venue", () => {
    expect(getBrokerageAdapter().name).toBe("paper_deterministic");
    expect(getBrokerageAdapter({ brokerageAdapter: "robinhood_mcp" }).name).toBe("robinhood_mcp");
  });

  it("paper adapter quotes deterministically with ±2 bps spread bounded by limit price", async () => {
    const paper = new PaperDeterministicAdapter();
    const buy = await paper.executeApprovedOrder({ ...approval, approvedBy: DEFAULT_HUMAN_PM });
    const again = await paper.executeApprovedOrder({ ...approval, approvedBy: DEFAULT_HUMAN_PM });
    expect(buy.avgFillPrice).toBe(144.53);
    expect(again.externalOrderId).toBe(buy.externalOrderId);
    const sell = await paper.executeApprovedOrder({
      ...approval,
      orderSpec: { ...NVDA_ORDER, side: "SELL" },
      approvedBy: DEFAULT_HUMAN_PM,
    });
    expect(sell.avgFillPrice).toBe(144.47);
    const limit = await paper.executeApprovedOrder({
      ...approval,
      orderSpec: { ...NVDA_ORDER, orderType: "LIMIT", limitPrice: 144.4 },
      approvedBy: DEFAULT_HUMAN_PM,
    });
    expect(limit.avgFillPrice).toBe(144.4);
    expect(getPaperReferenceQuote("AMD")).toBe(158.75);
    expect(getPaperReferenceQuote("ZZZZ")).toBe(getPaperReferenceQuote("zzzz"));
    await expect(
      paper.executeApprovedOrder({ ...approval, approvedBy: EQUITY_ANALYST_ACTOR })
    ).rejects.toBeInstanceOf(BrokerageAuthorizationError);
  });

  it("RobinhoodMcpAdapter refuses non-human (and non-PM) approvers without any network call", async () => {
    const fetchImpl = vi.fn();
    const adapter = new RobinhoodMcpAdapter({
      env: {
        brokerageAdapter: "robinhood_mcp",
        hasRobinhoodMcp: true,
        robinhoodMcpUrl: "https://robinhood-mcp.example.test/mcp",
        robinhoodMcpAuthToken: "test-token",
        adapterTimeoutMs: 1000,
      },
      fetchImpl,
    });
    for (const approvedBy of [EQUITY_ANALYST_ACTOR, RISK_OFFICER_ACTOR, SYSTEM_ACTOR, HUMAN_ANALYST]) {
      await expect(adapter.executeApprovedOrder({ ...approval, approvedBy })).rejects.toBeInstanceOf(
        BrokerageAuthorizationError
      );
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("RobinhoodMcpAdapter never fires unless explicitly opted in, even for a human PM", async () => {
    const fetchImpl = vi.fn();
    const adapter = new RobinhoodMcpAdapter({
      env: {
        brokerageAdapter: "paper_deterministic",
        hasRobinhoodMcp: true,
        robinhoodMcpUrl: "https://robinhood-mcp.example.test/mcp",
        robinhoodMcpAuthToken: "test-token",
        adapterTimeoutMs: 1000,
      },
      fetchImpl,
    });
    await expect(adapter.executeApprovedOrder({ ...approval, approvedBy: DEFAULT_HUMAN_PM })).rejects.toThrow(
      /not 'robinhood_mcp'/
    );
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("RobinhoodMcpAdapter places a human-PM-approved order over MCP with a bearer token", async () => {
    const calls: Array<{ body: { method: string; params?: Record<string, unknown> }; headers: Record<string, string> }> = [];
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      calls.push({ body, headers: init?.headers as Record<string, string> });
      if (body.method === "initialize") {
        return new Response(
          JSON.stringify({ jsonrpc: "2.0", id: body.id, result: { protocolVersion: "2025-06-18", capabilities: {} } }),
          { status: 200, headers: { "content-type": "application/json", "mcp-session-id": "sess-1" } }
        );
      }
      if (body.method === "notifications/initialized") return new Response(null, { status: 202 });
      const sse = `event: message\ndata: ${JSON.stringify({
        jsonrpc: "2.0",
        id: body.id,
        result: {
          content: [
            { type: "text", text: JSON.stringify({ id: "rh-123", state: "filled", cumulative_quantity: "120", average_price: "144.61" }) },
          ],
        },
      })}\n\n`;
      return new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } });
    });
    const adapter = new RobinhoodMcpAdapter({
      env: {
        brokerageAdapter: "robinhood_mcp",
        hasRobinhoodMcp: true,
        robinhoodMcpUrl: "https://robinhood-mcp.example.test/mcp",
        robinhoodMcpAuthToken: "test-token",
        adapterTimeoutMs: 1000,
      },
      fetchImpl,
    });
    const receipt = await adapter.executeApprovedOrder({ ...approval, approvedBy: DEFAULT_HUMAN_PM });
    expect(receipt).toMatchObject({
      adapterName: "robinhood_mcp",
      externalOrderId: "RH-rh-123",
      status: "FILLED",
      filledQty: 120,
      avgFillPrice: 144.61,
    });
    const toolCall = calls.find((c) => c.body.method === "tools/call");
    expect(toolCall?.headers.Authorization).toBe("Bearer test-token");
    expect(toolCall?.headers["Mcp-Session-Id"]).toBe("sess-1");
    expect(toolCall?.body.params).toMatchObject({ name: "place_order", arguments: { symbol: "NVDA", side: "buy", quantity: 120 } });
  });
});

describe("board: channels, threads, claims", () => {
  it("posts threaded messages chronologically and enforces claim leases", async () => {
    const root = await postBoardMessage({
      channelSlug: "desk-equities",
      author: DEFAULT_HUMAN_PM,
      body: "Signal task: evaluate NVDA catalyst",
      claim: { status: "open" },
    });
    expect(root.messageId).toMatch(/^msg_/);
    const reply = await postBoardMessage({ parentId: root.messageId, author: RISK_OFFICER_ACTOR, body: "On it" });
    expect(reply.channelSlug).toBe("desk-equities");
    expect(reply.parentId).toBe(root.messageId);

    const board = await listChannelsAndMessages("desk-equities");
    expect(board.messages.map((m) => m.messageId)).toEqual([root.messageId, reply.messageId]);

    const claimed = await claimTask(root.messageId, EQUITY_ANALYST_ACTOR);
    expect(claimed.claim?.status).toBe("claimed");
    expect(claimed.claim?.claimedBy?.actorId).toBe(EQUITY_ANALYST_ACTOR.actorId);
    expect(new Date(claimed.claim!.leaseExpiresAt!).getTime() - new Date(claimed.claim!.claimedAt!).getTime()).toBe(
      15 * 60_000
    );
    await expect(claimTask(root.messageId, RISK_OFFICER_ACTOR)).rejects.toMatchObject({ status: 409 });

    const completed = await completeTask(root.messageId, EQUITY_ANALYST_ACTOR);
    expect(completed.claim?.status).toBe("completed");
    const stored = (await listChannelsAndMessages("desk-equities")).messages.find((m) => m.messageId === root.messageId);
    expect(stored?.claim?.status).toBe("completed");
  });
});
