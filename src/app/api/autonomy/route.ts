import { z } from "zod";
import { getAutonomyMandate, resetAutonomyMandate, updateAutonomyMandate } from "@/lib/ledger/autonomy";
import { errorResponse, json, readJsonBody } from "@/lib/ledger/http";
import { withDeskAccess } from "@/lib/auth/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UpdateMandateSchema = z.object({
  enabled: z.boolean().optional(),
  maxAutoNotionalUsd: z.number().min(10_000).max(500_000).optional(),
  minConfidence: z.number().min(0.5).max(0.99).optional(),
  maxStopLossPct: z.number().min(0.5).max(10).optional(),
  reset: z.boolean().optional(),
}).strict();

function handleGET() {
  return json({ mandate: getAutonomyMandate() });
}

async function handlePOST(request: Request) {
  try {
    if (request.headers.has("X-Desk-MCP-Secret") || request.headers.has("Coder-Workspace")) {
      return json({ error: "Only the Desk operator may update the autonomy mandate.", code: "FORBIDDEN_ACTOR" }, 403);
    }
    const { reset, ...patch } = UpdateMandateSchema.parse(await readJsonBody(request));
    return json({ mandate: reset ? resetAutonomyMandate() : updateAutonomyMandate(patch) });
  } catch (error) {
    return errorResponse(error);
  }
}

export const GET = withDeskAccess(handleGET);
export const POST = withDeskAccess(handlePOST);
