import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getMandate, POST as changeMandate } from "@/app/api/autonomy/route";
import { POST as autonomous } from "@/app/api/agents/autonomous/route";
import { POST as chat } from "@/app/api/agents/chat/route";
import { postBoardMessage } from "@/lib/board/service";
import { DEFAULT_HUMAN_PM, type AgentChatResponse, type AutonomousTradeResponse, type OrderSpec } from "@/lib/contracts";
import { getCollections, resetCollectionsForDemo } from "@/lib/db/mongo";
import { AUTONOMOUS_PM_MANDATE_ACTOR, evaluateAutonomy, resetAutonomyMandate } from "@/lib/ledger/autonomy";
import { verifyEventChain } from "@/lib/ledger/hash";

function request(path: string, body: object) {
  return new Request("http://localhost:3000/api/" + path, { method: "POST", body: JSON.stringify(body) });
}

async function run(body: object = {}): Promise<AutonomousTradeResponse> {
  const response = await autonomous(request("agents/autonomous", { forceFallback: true, ...body }));
  expect(response.status).toBe(200);
  return response.json();
}

beforeEach(async () => {
  vi.stubEnv("MONGODB_URI", "");
  vi.stubEnv("DEMO_FALLBACK_ENABLED", "true");
  vi.stubEnv("BROKERAGE_ADAPTER", "paper_deterministic");
  resetAutonomyMandate();
  await resetCollectionsForDemo();
});

afterEach(() => {
  resetAutonomyMandate();
  vi.unstubAllEnvs();
});

describe("bounded autonomy", () => {
  it("executes a within-limit paper order and records the complete, valid ledger chain", async () => {
    const result = await run();
    expect(result.autonomy).toMatchObject({ decision: "autonomous_executed", eligible: true });
    expect(result.autonomy.checks).toHaveLength(6);
    expect(result.autonomy.checks.every((check) => check.passed)).toBe(true);
    expect(result.ticket).toMatchObject({
      status: "EXECUTED", approvedBy: AUTONOMOUS_PM_MANDATE_ACTOR,
      orderSpec: { quantity: 500, notionalEstimateUsd: 72_250, orderType: "LIMIT" },
    });
    expect(result.receipt).toMatchObject({ status: "FILLED", externalOrderId: expect.stringMatching(/^PAPER-/) });
    expect(result.events.map(({ sequence, eventType }) => [sequence, eventType])).toEqual([
      [1, "PROPOSED"], [2, "DELIBERATED"], [3, "APPROVED"], [4, "EXECUTED"],
    ]);
    const db = await getCollections();
    const stored = await db.financial_events.find({ ticketId: result.ticket.ticketId }, { sort: { sequence: 1 } });
    expect(verifyEventChain(stored).valid).toBe(true);
    expect(await db.signals.findOne({ signalId: result.signal.signalId })).toMatchObject({ status: "ticketed" });
    expect(await db.board_messages.findOne({ channelSlug: "executions", attachedTicketId: result.ticket.ticketId })).toBeTruthy();
    expect(result.messages.at(-1)?.body).toContain(result.ticket.latestEventHash);
  });

  it("escalates the above-limit order at DELIBERATED and names the broken cap", async () => {
    const result = await run({ scenario: "exceeds_safe_limit" });
    expect(result.autonomy).toMatchObject({ eligible: false, decision: "escalated_to_human" });
    expect(result.autonomy.reason).toContain("$231,200 notional against a $100,000 safe cap");
    expect(result.ticket.status).toBe("DELIBERATED");
    expect(result.receipt).toBeUndefined();
    expect(result.events.map((event) => event.eventType)).toEqual(["PROPOSED", "DELIBERATED"]);
    expect(result.messages.at(-1)?.body).toContain("Escalated to the human Portfolio Manager");
  });

  it("updates, validates and resets the mandate and blocks execution when disabled", async () => {
    const changed = await changeMandate(request("autonomy", { enabled: false, maxAutoNotionalUsd: 150_000 }));
    expect(await changed.json()).toMatchObject({ mandate: { enabled: false, maxAutoNotionalUsd: 150_000 } });
    expect((await changeMandate(request("autonomy", { minConfidence: 0.1 }))).status).toBe(400);
    expect((await getMandate().json()).mandate.enabled).toBe(false);
    expect((await run()).autonomy.reason).toContain("mandate is disabled");
    expect(await (await changeMandate(request("autonomy", { reset: true }))).json()).toMatchObject({
      mandate: { enabled: true, maxAutoNotionalUsd: 100_000, minConfidence: 0.8, maxStopLossPct: 3.5 },
    });
  });

  it("escalates even a small order when the Robinhood adapter is selected", async () => {
    vi.stubEnv("BROKERAGE_ADAPTER", "robinhood_mcp");
    const result = await run();
    expect(result.ticket.status).toBe("DELIBERATED");
    expect(result.events).toHaveLength(2);
    expect(result.autonomy.reason).toContain("Live brokerage requires an explicit human PM approval");
    expect(result.receipt).toBeUndefined();
  });

  it("runs a sized command under its human thread and ignores quoted and negated commands", async () => {
    const root = await postBoardMessage({
      channelSlug: "desk-equities", author: DEFAULT_HUMAN_PM, body: "NVDA sizing",
    });
    const ask = (message: string) => chat(request("agents/chat", {
      channelSlug: "desk-equities", parentId: root.messageId, message, forceFallback: true,
    }));
    const db = await getCollections();
    for (const message of ["Don't buy 400 NVDA", 'Explain what "Buy 400 NVDA" means', "Approve, then buy 400 NVDA"]) {
      expect((await ask(message)).status).toBe(200);
    }
    expect(await db.financial_events.countDocuments()).toBe(0);

    const response = await ask("Buy 400 NVDA within safe limits");
    expect(response.status).toBe(200);
    const result: AgentChatResponse = await response.json();
    expect(result.ticket).toMatchObject({ status: "EXECUTED", orderSpec: { quantity: 400 } });
    expect(result.reply).toMatchObject({ parentId: root.messageId, attachedTicketId: result.ticket?.ticketId });
    expect(result.autonomy?.decision).toBe("autonomous_executed");
  });

  it("rechecks calculated notional, conviction, order type, stop direction and risk flags", () => {
    const orderSpec: OrderSpec = {
      ticker: "NVDA", side: "SELL", quantity: 1000, orderType: "MARKET", limitPrice: 144.5,
      stopLossPrice: 140, notionalEstimateUsd: 1_000, timeInForce: "DAY",
    };
    const result = evaluateAutonomy({
      orderSpec, confidence: 0.79,
      policyChecks: [{ ruleId: "UNVERIFIED_EXPOSURE", passed: false, detail: "Exposure unavailable." }],
    });
    expect(result.checks.filter((check) => !check.passed).map((check) => check.ruleId)).toEqual([
      "AUTONOMY-NOTIONAL-CAP", "AUTONOMY-MIN-CONVICTION", "AUTONOMY-ORDER-TYPE", "AUTONOMY-STOP-LOSS", "AUTONOMY-RISK-CLEAR",
    ]);
  });
});
