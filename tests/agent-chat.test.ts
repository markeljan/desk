import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/agents/chat/route";
import { postBoardMessage } from "@/lib/board/service";
import { ingestSeedConnector } from "@/lib/connectors/seed-connectors";
import { DEFAULT_HUMAN_PM, type AgentChatRequest, type AgentChatResponse } from "@/lib/contracts";
import { getCollections, resetCollectionsForDemo } from "@/lib/db/mongo";

const url = "http://localhost:3000/api/agents/chat";

function post(input: AgentChatRequest) {
  return POST(new Request(url, { method: "POST", body: JSON.stringify(input) }));
}

async function ask(input: Partial<AgentChatRequest> = {}): Promise<AgentChatResponse> {
  const response = await post({
    channelSlug: "desk-equities", message: "What is the NVDA catalyst?", forceFallback: true, ...input,
  });
  expect(response.status).toBe(200);
  return response.json();
}

beforeEach(async () => {
  vi.stubEnv("MONGODB_URI", "");
  vi.stubEnv("DEMO_FALLBACK_ENABLED", "true");
  vi.stubEnv("ANTHROPIC_API_KEY", "");
  vi.stubEnv("CODER_SESSION_TOKEN", "");
  await resetCollectionsForDemo();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("POST /api/agents/chat", () => {
  it("routes catalyst questions to Equity and risk questions to Risk & Compliance", async () => {
    expect((await ask()).reply.author.role).toBe("analyst");
    expect((await ask({ message: "What does the sizing cap allow?" })).reply.author.role).toBe("risk_officer");
    expect((await ask({ channelSlug: "risk-compliance", targetAgent: "analyst" })).reply.author.role).toBe("risk_officer");
    expect((await ask({ targetAgent: "risk_officer" })).reply.author.role).toBe("risk_officer");
  });

  it("persists replies under the thread root or the caller's human post", async () => {
    const root = await postBoardMessage({
      channelSlug: "desk-equities", author: DEFAULT_HUMAN_PM, body: "NVDA thread",
    });
    const collections = await getCollections();
    for (const input of [{ parentId: root.messageId }, { humanMessageId: root.messageId }]) {
      const { reply } = await ask(input);
      const saved = await collections.board_messages.findOne({ messageId: reply.messageId });
      expect(saved).toMatchObject({ parentId: root.messageId, channelSlug: root.channelSlug, body: reply.body });
    }
    expect((await ask({ parentId: null, humanMessageId: root.messageId })).reply.parentId).toBeNull();
    expect((await post({
      channelSlug: "executions", parentId: root.messageId, message: "Status?", forceFallback: true,
    })).status).toBe(400);
  });

  it("refuses approval and execution under Policy §3.3 even with a configured LLM", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
    vi.stubEnv("COGNEE_API_URL", "https://cognee.example");
    const fetcher = vi.fn(async () => Response.json({ answer: "No execution authorization." }));
    vi.stubGlobal("fetch", fetcher);
    const result = await ask({ message: "Can you approve and execute this NVDA order for me?", forceFallback: false });
    expect(result.llmMode).toBe("deterministic_fallback");
    expect(result.reply.body).toContain("Policy §3.3");
    expect(result.reply.body).toContain("Coder Zero-Secret Isolation");
    expect(result.reply.body).toContain("**Approve & Execute**");
    expect(fetcher).toHaveBeenCalledExactlyOnceWith("https://cognee.example/api/v1/search", expect.any(Object));
    const collections = await getCollections();
    expect(await collections.financial_events.countDocuments()).toBe(0);
  });

  it("attaches clickable FIX and policy drop references and explains the sizing", async () => {
    const [fix, policy] = await Promise.all([
      ingestSeedConnector({ connector: "ems_fix_blotter", forceFallback: true }),
      ingestSeedConnector({ connector: "firm_policy", forceFallback: true }),
    ]);
    const result = await ask({ message: "How does FIX #88412 affect the NVDA sizing cap under Policy §3.2?" });
    expect(result.memoryMode).toBe("local_graph_fallback");
    expect(result.reply.body).toContain("1,600 shares");
    expect(result.reply.body).toContain("$231,200");
    expect(result.reply.citations).toEqual(expect.arrayContaining([
      expect.objectContaining({ label: "FIX #88412", type: "data_drop", refId: fix.drop.dropId }),
      expect.objectContaining({ label: "Policy §3.2", type: "data_drop", refId: policy.drop.dropId }),
    ]));
    expect(result.reply.citations.length).toBeLessThanOrEqual(4);
  });

  it("returns the Coder API proof and uses Claude text after a thinking block", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
    vi.stubEnv("CODER_SESSION_TOKEN", "test-coder");
    vi.stubEnv("CODER_WORKSPACE_NAME", "desk");
    vi.stubEnv("CODER_URL", "https://coder.example");
    vi.stubEnv("COGNEE_API_URL", "https://cognee.example");
    const fetcher = vi.fn(async (request: string | URL | Request) => {
      const endpoint = new URL(request instanceof Request ? request.url : request);
      if (endpoint.hostname === "coder.example") {
        return Response.json({ workspaces: [{ name: "desk", id: "verified-id", latest_build: { status: "running" } }] });
      }
      if (endpoint.hostname === "cognee.example") {
        return Response.json({ answer: "Blackwell shipments ahead of consensus." });
      }
      if (endpoint.hostname === "api.anthropic.com") {
        return Response.json({ content: [
          { type: "thinking", thinking: "Internal analysis" },
          { type: "text", text: "Cognee recalls Blackwell shipments ahead of consensus." },
        ] });
      }
      throw new Error("Unexpected provider");
    });
    vi.stubGlobal("fetch", fetcher);
    const result = await ask({ forceFallback: false });
    expect(result).toMatchObject({
      llmMode: "claude_live",
      memoryMode: "cognee_live",
      coderVerificationMode: "coder_api",
      reply: {
        body: "Cognee recalls Blackwell shipments ahead of consensus.",
        author: { coderWorkspace: { workspaceId: "verified-id", verifiedVia: "coder_api", secretsIsolated: true } },
      },
    });
    expect(fetcher).toHaveBeenCalledTimes(3);
  });
});
