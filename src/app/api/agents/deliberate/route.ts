import { authenticatedWorkspace } from "@/lib/agents/coder-verify";
import { controlPlaneOrigin, DeliberationError } from "@/lib/agents/control-plane";
import { deliberate, DeliberateRequestSchema } from "@/lib/agents/deliberate";
import { withDeskAccess } from "@/lib/auth/access";

export const runtime = "nodejs";

async function handlePOST(request: Request) {
  const parsed = DeliberateRequestSchema.safeParse(await request.json().catch(() => undefined));
  if (!parsed.success) return Response.json({ error: "Invalid deliberation request." }, { status: 400 });
  const mcpWorkspace = authenticatedWorkspace(request.headers);
  if (request.headers.has("X-Desk-MCP-Secret") && !mcpWorkspace) {
    return Response.json({ error: "Desk MCP authentication failed." }, { status: 401 });
  }
  try {
    const origin = process.env.VERCEL === "1" ? undefined : controlPlaneOrigin(request.url);
    return Response.json(await deliberate(parsed.data, { origin, mcpWorkspace }));
  } catch (error) {
    if (error instanceof DeliberationError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    return Response.json({ error: "Desk deliberation failed." }, { status: 500 });
  }
}

export const POST = withDeskAccess(handlePOST);
