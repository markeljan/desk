import { AgentChatRequestSchema, chatWithAgent } from "@/lib/agents/chat";
import { isDeskHttpError } from "@/lib/ledger/errors";

export const runtime = "nodejs";

export async function POST(request: Request) {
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
