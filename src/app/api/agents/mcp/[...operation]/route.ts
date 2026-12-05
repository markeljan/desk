import { EQUITY_ANALYST_ACTOR } from "@/lib/contracts";
import { authenticatedWorkspace, mcpWorkspaceProof, withWorkspace } from "@/lib/agents/coder-verify";
import { controlPlaneOrigin, controlPlanePost } from "@/lib/agents/control-plane";
import { deskToolRequest, type DeskToolName } from "@/lib/agents/mcp-contract";
import { getEnv } from "@/lib/env";
import { withDeskAccess } from "@/lib/auth/access";

export const runtime = "nodejs";

async function handlePOST(request: Request, { params }: { params: Promise<{ operation: string[] }> }) {
  const workspace = authenticatedWorkspace(request.headers);
  if (!workspace) return Response.json({ error: "Desk MCP authentication failed." }, { status: 401 });

  const operation = (await params).operation.join("/");
  const input: unknown = await request.json().catch(() => undefined);
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return Response.json({ error: "Invalid Desk MCP input." }, { status: 400 });
  }
  let tool: DeskToolName;
  switch (operation) {
    case "api/ingest": tool = "ingest_data_drop"; break;
    case "api/memory/query": tool = "recall_desk_memory"; break;
    case "api/tickets": tool = "propose_trade_ticket"; break;
    case "api/board": {
      const { action } = input as { action?: unknown };
      if (action === "post") tool = "post_board_update";
      else if (action === "claim") tool = "claim_task";
      else return Response.json({ error: "Board operation not available to Desk MCP." }, { status: 403 });
      break;
    }
    default: return Response.json({ error: "Operation not available to Desk MCP." }, { status: 404 });
  }
  const actor = withWorkspace(EQUITY_ANALYST_ACTOR, mcpWorkspaceProof(workspace));
  let dispatch;
  try {
    // Rebuild the request from the allowlisted fields; never forward caller-supplied identity.
    dispatch = deskToolRequest(tool, input, actor);
  } catch {
    return Response.json({ error: "Invalid Desk MCP input." }, { status: 400 });
  }
  try {
    const body = tool === "recall_desk_memory"
      ? { ...dispatch.body, datasetName: getEnv().cogneeDatasetName }
      : dispatch.body;
    const upstream = await controlPlanePost(controlPlaneOrigin(request.url), dispatch.path, body);
    if (!upstream.ok) return Response.json({ error: "Desk rejected MCP operation." }, { status: upstream.status });
    return Response.json(await upstream.json(), { status: upstream.status });
  } catch {
    return Response.json({ error: "Desk control plane unavailable." }, { status: 502 });
  }
}

export const POST = withDeskAccess(handlePOST);
