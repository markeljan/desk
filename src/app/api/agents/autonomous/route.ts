import { runAutonomousTrade } from "@/lib/agents/autonomous";
import { errorResponse, json, readJsonBody } from "@/lib/ledger/http";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    return json(await runAutonomousTrade(await readJsonBody(request)));
  } catch (error) {
    return errorResponse(error);
  }
}
