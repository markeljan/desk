import { authenticatedWorkspace } from "@/lib/agents/coder-verify";
import { controlPlaneOrigin, DeliberationError } from "@/lib/agents/control-plane";
import { deliberate, DeliberateRequestSchema } from "@/lib/agents/deliberate";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const parsed = DeliberateRequestSchema.safeParse(await request.json().catch(() => undefined));
  if (!parsed.success) return Response.json({ error: "Invalid deliberation request." }, { status: 400 });
  const mcpWorkspace = authenticatedWorkspace(request.headers);
  if (request.headers.has("X-Desk-MCP-Secret") && !mcpWorkspace) {
    return Response.json({ error: "Desk MCP authentication failed." }, { status: 401 });
  }
  try {
    return Response.json(await deliberate(parsed.data, { origin: controlPlaneOrigin(request.url), mcpWorkspace }));
  } catch (error) {
    if (error instanceof DeliberationError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    return Response.json({ error: "Desk deliberation failed." }, { status: 500 });
  }
}
