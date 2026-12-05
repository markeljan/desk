import { z } from "zod";
import { EQUITY_ANALYST_ACTOR, type ActorIdentity } from "../../src/lib/contracts/board";
import {
  deskToolInputs,
  deskToolRequest,
  type DeskToolName,
} from "../../src/lib/agents/mcp-contract";

interface DeskMcpConnection {
  apiUrl: string;
  sharedSecret: string;
  workspaceName: string;
}

function connection(): DeskMcpConnection {
  return {
    apiUrl: process.env.DESK_API_URL?.trim() || "http://localhost:3000",
    sharedSecret: process.env.DESK_MCP_SHARED_SECRET?.trim() || "",
    workspaceName: process.env.CODER_WORKSPACE_NAME?.trim() || "desk-analyst-sandbox",
  };
}

async function callDesk(tool: DeskToolName, input: unknown, config: DeskMcpConnection) {
  if (!config.sharedSecret) throw new Error("Desk MCP shared secret is not configured.");
  const base = new URL(config.apiUrl);
  if (!["http:", "https:"].includes(base.protocol) || base.username || base.password || base.search || base.hash) {
    throw new Error("Invalid Desk API URL.");
  }
  const actor: ActorIdentity = {
    ...EQUITY_ANALYST_ACTOR,
    coderWorkspace: {
      workspaceId: config.workspaceName,
      templateName: "desk-analyst-sandbox",
      verifiedVia: "coder_mcp",
      secretsIsolated: true,
    },
  };
  const { path, body } = deskToolRequest(tool, input, actor);
  const response = await fetch(`${base.href.replace(/\/+$/, "")}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Desk-MCP-Secret": config.sharedSecret,
      "Coder-Workspace": config.workspaceName,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(12_000),
    redirect: "error",
  });
  if (!response.ok) throw new Error(`Desk API rejected ${tool} (${response.status}).`);
  return await response.json() as unknown;
}

function defineTool<T extends DeskToolName>(name: T, description: string) {
  const schema = deskToolInputs[name].strict();
  return {
    name,
    description,
    inputSchema: schema.shape,
    handler: (input: unknown, config = connection()) => callDesk(name, schema.parse(input), config),
  };
}

export const SAFE_DESK_MCP_TOOLS = [
  defineTool("ingest_data_drop", "Submit a data drop to the desk sanitization pipeline."),
  defineTool("recall_desk_memory", "Search desk memory for grounded evidence and citations."),
  defineTool("post_board_update", "Post a cited board update or a threaded reply."),
  defineTool("claim_task", "Claim an existing board task."),
  defineTool("propose_trade_ticket", "Submit an advisory trade ticket in the PROPOSED state."),
] as const;

export function toolError(error: unknown): string {
  return error instanceof z.ZodError
    ? "Invalid Desk MCP tool input."
    : "Desk MCP request failed. Check the control-plane URL, shared secret, and server status.";
}
