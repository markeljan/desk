import type { AgentChatRequest, AgentChatResponse, BoardMessageDocument } from "@/lib/contracts";

/** Live agents run a Cognee recall + Claude turn inside the Coder boundary; give them headroom. */
const AGENT_CHAT_TIMEOUT_MS = 180_000;

export type AgentChatResult =
  | { ok: true; data: AgentChatResponse }
  | { ok: false; status: number; error: string };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isMessage(value: unknown): value is BoardMessageDocument {
  return (
    isObject(value) &&
    typeof value.messageId === "string" &&
    typeof value.body === "string" &&
    isObject(value.author)
  );
}

/** POST /api/agents/chat — never throws; folds network, timeout and contract failures into `{ ok: false }`. */
export async function postAgentChat(payload: AgentChatRequest): Promise<AgentChatResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AGENT_CHAT_TIMEOUT_MS);
  try {
    const response = await fetch("/api/agents/chat", {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const text = await response.text();
    let parsed: unknown = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    if (!response.ok) {
      const body = isObject(parsed) ? parsed : {};
      const error =
        (typeof body.error === "string" && body.error) ||
        (response.status === 404
          ? "The agent chat endpoint isn't available yet."
          : `The desk agent couldn't reply (HTTP ${response.status}).`);
      return { ok: false, status: response.status, error };
    }
    const body = isObject(parsed) ? parsed : {};
    if (!isMessage(body.reply)) {
      return { ok: false, status: response.status, error: "The desk agent returned an empty reply." };
    }
    const reply = {
      ...body.reply,
      citations: Array.isArray(body.reply.citations) ? body.reply.citations : [],
    } as BoardMessageDocument;
    return {
      ok: true,
      data: {
        reply,
        ticket: isObject(body.ticket) && typeof body.ticket.ticketId === "string" ? (body.ticket as unknown as AgentChatResponse["ticket"]) : undefined,
        autonomy: isObject(body.autonomy) ? (body.autonomy as unknown as AgentChatResponse["autonomy"]) : undefined,
        llmMode: body.llmMode === "claude_live" ? "claude_live" : "deterministic_fallback",
        memoryMode: body.memoryMode === "cognee_live" ? "cognee_live" : "local_graph_fallback",
        coderVerificationMode:
          body.coderVerificationMode === "coder_api" || body.coderVerificationMode === "coder_mcp"
            ? body.coderVerificationMode
            : "simulated_boundary",
      },
    };
  } catch (error) {
    const aborted = error instanceof DOMException && error.name === "AbortError";
    return {
      ok: false,
      status: 0,
      error: aborted
        ? "The desk agent took longer than 3 minutes. Try again, or switch to Desk Mode to inspect the pipeline."
        : "Couldn't reach the desk agent. Check your connection and try again.",
    };
  } finally {
    clearTimeout(timer);
  }
}

/** `@risk …` routes to the Risk Officer, `@analyst …` to the Equity Analyst, anything else is auto-routed. */
export function targetFromText(text: string): AgentChatRequest["targetAgent"] {
  const lower = text.toLowerCase();
  if (/@risk\b|@risk[-_ ]?officer\b|@compliance\b/.test(lower)) return "risk_officer";
  if (/@analyst\b|@equity\b/.test(lower)) return "analyst";
  return "auto";
}
