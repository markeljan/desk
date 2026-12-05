import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SAFE_DESK_MCP_TOOLS } from "../mcp/desk-mcp/tools";
import { POST as mcpIngress } from "@/app/api/agents/mcp/[...operation]/route";
import { POST as deliberateRoute } from "@/app/api/agents/deliberate/route";
import { verifyCoderActors } from "@/lib/agents/coder-verify";
import { createDeskWrites } from "@/lib/agents/control-plane";
import { deliberate } from "@/lib/agents/deliberate";
import { DEFAULT_HUMAN_PM, type BoardPostRequest, type SanitizedDropDocument } from "@/lib/contracts";
import { getCollections, resetCollectionsForDemo } from "@/lib/db/mongo";

const tools = [
  "ingest_data_drop", "recall_desk_memory", "post_board_update", "claim_task", "propose_trade_ticket",
];
const sharedSecret = "unit-test-desk-mcp-credential-only";
const workspace = "desk-analyst-sandbox";
const origin = "http://localhost:3000";

beforeEach(async () => {
  vi.stubEnv("MONGODB_URI", "");
  vi.stubEnv("CODER_SESSION_TOKEN", "");
  vi.stubEnv("CODER_WORKSPACE_NAME", workspace);
  vi.stubEnv("DESK_MCP_SHARED_SECRET", sharedSecret);
  vi.stubEnv("NEXT_PUBLIC_APP_URL", origin);
  vi.stubEnv("DEMO_FALLBACK_ENABLED", "true");
  await resetCollectionsForDemo();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function seedDrops() {
  const db = await getCollections();
  const records = [
    { dropId: "drop_fix", sourceType: "ems_fix_blotter", text: "FIX #88412 NVDA -6.4% -$294,400." },
    { dropId: "drop_policy", sourceType: "firm_policy", text: "Policy \u00a73.2: $250,000 cap and mandatory 3.5% stop." },
    { dropId: "drop_catalyst", sourceType: "market_wire", text: "NVDA Blackwell shipment momentum." },
  ] as const;
  for (const record of records) {
    const drop: SanitizedDropDocument = {
      dropId: record.dropId, sourceType: record.sourceType, sourceName: "Sanitized test fixture",
      contentHash: record.dropId, rawPreview: record.text, sanitizedText: record.text,
      structuredRecords: record.dropId === "drop_catalyst"
        ? [{ ticker: "NVDA", summary: record.text, headline: record.text, referencePriceUsd: 144.50 }]
        : [],
      tickers: ["NVDA"], createdAt: "2026-12-05T13:00:00.000Z", submittedBy: DEFAULT_HUMAN_PM,
      sanitization: { piiRedactedCount: 0, promptInjectionFlags: [], normalizedRecordsCount: 1, extractedTickers: ["NVDA"], warnings: [] },
      memorySync: { provider: "local_graph_fallback", status: "fallback_indexed", datasetName: "desk_memory", syncedAt: "2026-12-05T13:00:00.000Z", latencyMs: 0 },
    };
    await db.data_drops.insertOne(drop);
  }
  return db;
}

describe("Coder MCP boundary", () => {
  it("exposes exactly five control-plane tools with no execution or fund movement names", () => {
    const names = SAFE_DESK_MCP_TOOLS.map((tool) => tool.name);
    expect(names).toEqual(tools);
    for (const name of names) {
      expect(name).not.toMatch(/approve|execute|place_order|robinhood|broker|withdraw|transfer/i);
    }
  });

  it("only configures Desk environment variables in the workspace and MCP client", () => {
    const client = readFileSync(new URL("../infra/coder/.mcp.json", import.meta.url), "utf8");
    const template = readFileSync(new URL("../infra/coder/main.tf", import.meta.url), "utf8");
    for (const source of [client, template]) {
      expect(source).not.toMatch(/ROBINHOOD_MCP_AUTH_TOKEN|ANTHROPIC_API_KEY|MONGODB_URI/);
    }
    expect(Object.keys(JSON.parse(client).mcpServers["desk-control-plane"].env).sort()).toEqual([
      "CODER_WORKSPACE_NAME", "DESK_API_URL", "DESK_MCP_SHARED_SECRET",
    ]);
  });

  it("sends a fixed board claim with Desk auth and rejects extra tool fields", async () => {
    const fetcher = vi.fn(async () => Response.json({ message: { messageId: "msg_1" } }));
    vi.stubGlobal("fetch", fetcher);
    const claim = SAFE_DESK_MCP_TOOLS.find((tool) => tool.name === "claim_task")!;
    const config = { apiUrl: `${origin}/api/agents/mcp`, sharedSecret, workspaceName: workspace };
    expect(() => claim.handler({ messageId: "msg_1", action: "complete" }, config)).toThrow();
    await expect(claim.handler({ messageId: "msg_1" }, config)).resolves.toEqual({ message: { messageId: "msg_1" } });
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(
      `${origin}/api/agents/mcp/api/board`,
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ "X-Desk-MCP-Secret": sharedSecret, "Coder-Workspace": workspace }),
        body: expect.stringContaining('"action":"claim"'),
      }),
    );
  });

  it("authenticates the scoped ingress, rewrites forged identities, and denies dangerous paths", async () => {
    const fetcher = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ message: {} }));
    vi.stubGlobal("fetch", fetcher);
    const send = (operation: string[], body: object, secret = sharedSecret) => mcpIngress(
      new Request(`${origin}/api/agents/mcp/${operation.join("/")}`, {
        method: "POST", body: JSON.stringify(body),
        headers: { "X-Desk-MCP-Secret": secret, "Coder-Workspace": workspace },
      }),
      { params: Promise.resolve({ operation }) },
    );
    expect((await send(["api", "board"], { action: "post", body: "test" }, "forged")).status).toBe(401);
    expect((await send(["api", "tickets", "tkt_1", "transition"], { eventType: "APPROVED" })).status).toBe(404);
    expect((await send(["api", "board"], { action: "complete", messageId: "msg_1" })).status).toBe(403);
    expect(fetcher).not.toHaveBeenCalled();
    expect((await send(["api", "board"], { action: "post", body: "test", author: DEFAULT_HUMAN_PM })).status).toBe(200);
    const [url, call] = fetcher.mock.calls[0];
    expect(url).toBe(`${origin}/api/board`);
    expect(JSON.parse(String(call.body))).toMatchObject({
      author: { kind: "coder_agent", coderWorkspace: { workspaceId: workspace, verifiedVia: "coder_mcp", secretsIsolated: true } },
    });
  });

  it("uses Coder API proof only for the configured workspace", async () => {
    vi.stubEnv("CODER_URL", "https://coder.example.test");
    vi.stubEnv("CODER_SESSION_TOKEN", "unit-test-coder-token");
    const fetcher = vi.fn()
      .mockResolvedValueOnce(Response.json({ workspaces: [{ name: "another-workspace", id: "ws_other" }] }))
      .mockResolvedValueOnce(Response.json({
        workspaces: [{ name: workspace, id: "ws_desk", template_name: workspace, latest_build: { status: "running" } }],
      }));
    vi.stubGlobal("fetch", fetcher);
    expect((await verifyCoderActors()).mode).toBe("simulated_boundary");
    expect(await verifyCoderActors()).toMatchObject({
      mode: "coder_api",
      analyst: { coderWorkspace: { workspaceId: "ws_desk", verifiedVia: "coder_api", secretsIsolated: true } },
    });
    expect(fetcher).toHaveBeenLastCalledWith(
      expect.any(URL),
      expect.objectContaining({ headers: { "Coder-Session-Token": "unit-test-coder-token" }, signal: expect.any(AbortSignal) }),
    );
  });
});

describe("desk deliberation", () => {
  it("cites the catalyst, prior drawdown, and policy in deterministic fallback and stops at DELIBERATED", async () => {
    const db = await seedDrops();
    const result = await deliberate({ forceFallback: true });
    const [root, reply, audit] = result.messages;
    expect(result).toMatchObject({
      llmMode: "deterministic_fallback",
      memoryMode: "local_graph_fallback",
      coderVerificationMode: "simulated_boundary",
      signal: { ticker: "NVDA", status: "ticketed", sourceDropIds: ["drop_catalyst", "drop_fix", "drop_policy"] },
      ticket: { status: "DELIBERATED" },
    });
    expect(root).toMatchObject({
      author: { actorId: "agent:analyst-equities" }, channelSlug: "desk-equities", parentId: null,
      claim: { status: "completed", claimedBy: { actorId: "agent:analyst-equities" } },
    });
    expect(root.citations).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: "cognee_memory" }),
      expect.objectContaining({ type: "data_drop", refId: "drop_catalyst" }),
    ]));
    expect(reply).toMatchObject({ parentId: root.messageId, author: { actorId: "agent:risk-officer" } });
    expect(audit.channelSlug).toBe("risk-compliance");
    for (const message of [reply, audit]) {
      expect(message.body).toContain("FIX #88412");
      expect(message.body).toContain("Policy \u00a73.2");
      expect(message.citations).toEqual(expect.arrayContaining([
        expect.objectContaining({ refId: "drop_fix" }),
        expect.objectContaining({ refId: "drop_policy" }),
      ]));
    }
    expect(result.events.map((event) => event.eventType)).toEqual(["PROPOSED", "DELIBERATED"]);
    expect(result.events[0].orderSpec).toMatchObject({ quantity: 2400, notionalEstimateUsd: 346_800 });
    expect(result.ticket.orderSpec).toMatchObject({
      quantity: 1600, notionalEstimateUsd: 231_200, stopLossPrice: 139.45, orderType: "LIMIT", timeInForce: "DAY",
    });
    expect(result.ticket.orderSpec.stopLossPrice).toBeGreaterThanOrEqual(144.50 * 0.965);
    expect(result.ticket.policyChecks.map(({ ruleId }) => ruleId)).toEqual([
      "POLICY-3.1-SECTOR-CAP", "POLICY-3.2-POST-DRAWDOWN-5PCT-CAP",
      "POLICY-3.2-MANDATORY-STOP-LOSS", "POLICY-3.3-HUMAN-APPROVAL-REQUIRED",
    ]);
    const stored = await db.financial_events.find({ ticketId: result.ticket.ticketId }, { sort: { sequence: 1 } });
    expect(stored.map(({ eventType }) => eventType)).toEqual(["PROPOSED", "DELIBERATED"]);
    expect(stored[0].prevEventHash).toBe("GENESIS");
    expect(stored[0].eventHash).toMatch(/^[a-f0-9]{64}$/);
    expect(stored[1].prevEventHash).toBe(stored[0].eventHash);
    expect(result.ticket.latestEventHash).toBe(stored[1].eventHash);
    expect(await db.signals.findOne({ signalId: result.signal.signalId })).toMatchObject({ status: "ticketed" });
  });

  it("calls the canonical HTTP API in order when reachable and forwards only DELIBERATED", async () => {
    const db = await seedDrops();
    const api = createDeskWrites(db);
    let proposal: Awaited<ReturnType<typeof api.propose>>;
    const calls: string[] = [];
    const fetcher = vi.fn(async (url: string, init: RequestInit) => {
      const path = new URL(url).pathname;
      const body = JSON.parse(String(init.body));
      calls.push(path === "/api/board" ? `${path}:${body.action}` : path);
      if (path === "/api/memory/query") return Response.json({ provider: "local_graph_fallback", answer: "Local evidence", citations: [] });
      if (path === "/api/board") {
        const input = body as BoardPostRequest & { author: NonNullable<BoardPostRequest["author"]> };
        return Response.json({ message: await api.board(input), storageMode: db.mode });
      }
      if (path === "/api/tickets") {
        proposal = await api.propose(body);
        return Response.json(proposal, { status: 201 });
      }
      expect(path).toBe(`/api/tickets/${proposal.ticket.ticketId}/transition`);
      expect(body).toMatchObject({ eventType: "DELIBERATED", autoExecuteOnApprove: false, actor: { kind: "coder_agent" } });
      return Response.json(await api.deliberate(proposal, body));
    });
    vi.stubGlobal("fetch", fetcher);
    const response = await deliberateRoute(new Request(`${origin}/api/agents/deliberate`, {
      method: "POST", body: JSON.stringify({ forceFallback: true }),
      headers: { "X-Desk-MCP-Secret": sharedSecret, "Coder-Workspace": workspace },
    }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ticket: { status: "DELIBERATED" }, coderVerificationMode: "coder_mcp" });
    expect(calls).toEqual([
      "/api/memory/query", "/api/board:post", "/api/board:claim", "/api/tickets",
      "/api/board:post", "/api/board:post", `/api/tickets/${proposal!.ticket.ticketId}/transition`, "/api/board:complete",
    ]);
  });

  it("does not bypass control-plane rejection with direct collection writes", async () => {
    const db = await seedDrops();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "denied" }, { status: 403 })));
    await expect(deliberate({ forceFallback: true }, { origin })).rejects.toThrow("Desk rejected write at /api/board");
    expect(await db.board_messages.countDocuments()).toBe(0);
    expect(await db.financial_events.countDocuments()).toBe(0);
  });

  it("uses collections if the sibling lane routes are absent", async () => {
    const db = await seedDrops();
    const fetcher = vi.fn(async (_url: string) => new Response("Not Found", { status: 404 }));
    vi.stubGlobal("fetch", fetcher);
    const result = await deliberate({ forceFallback: true }, { origin });
    expect(result.ticket.status).toBe("DELIBERATED");
    expect(await db.financial_events.countDocuments()).toBe(2);
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
      `${origin}/api/memory/query`, `${origin}/api/board`, `${origin}/api/tickets`,
    ]);
  });
});
