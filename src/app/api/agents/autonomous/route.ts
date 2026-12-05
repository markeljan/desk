import { runAutonomousTrade } from "@/lib/agents/autonomous";
import { errorResponse, json, readJsonBody } from "@/lib/ledger/http";
import { withDeskAccess } from "@/lib/auth/access";

export const runtime = "nodejs";

async function handlePOST(request: Request) {
  try {
    return json(await runAutonomousTrade(await readJsonBody(request)));
  } catch (error) {
    return errorResponse(error);
  }
}

export const POST = withDeskAccess(handlePOST);
