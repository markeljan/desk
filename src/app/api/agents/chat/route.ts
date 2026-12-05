import { AgentChatRequestSchema, chatWithAgent } from "@/lib/agents/chat";
import { isDeskHttpError } from "@/lib/ledger/errors";
import { withDeskAccess } from "@/lib/auth/access";

export const runtime = "nodejs";

async function handlePOST(request: Request) {
  const parsed = AgentChatRequestSchema.safeParse(await request.json().catch(() => undefined));
  if (!parsed.success) return Response.json({ error: "Invalid agent chat request." }, { status: 400 });
  try {
    return Response.json(await chatWithAgent(parsed.data));
  } catch (error) {
    if (isDeskHttpError(error)) {
      return Response.json({ error: error.message, code: error.code }, { status: error.status });
    }
    return Response.json({ error: "Desk agent chat failed." }, { status: 500 });
  }
}

export const POST = withDeskAccess(handlePOST);
