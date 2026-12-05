import { TransitionTicketRequestSchema, type TicketActionResponse } from "@/lib/contracts";
import { LedgerValidationError } from "@/lib/ledger/errors";
import { errorResponse, json, readJsonBody } from "@/lib/ledger/http";
import { transitionTradeTicket } from "@/lib/ledger/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/tickets/:ticketId/transition (TransitionTicketRequestSchema)
 *  200 TicketActionResponse
 *  400 validation error
 *  403 { error, code: "FORBIDDEN_ACTOR" } — e.g. coder_agent attempting APPROVED / EXECUTED
 *  404 { error, code: "TICKET_NOT_FOUND" }
 *  409 { error, code: "INVALID_TRANSITION" | "CONCURRENT_TRANSITION" | "LEDGER_INTEGRITY_VIOLATION" }
 */
export async function POST(request: Request, context: { params: Promise<{ ticketId: string }> }) {
  try {
    const { ticketId } = await context.params;
    if (!ticketId) throw new LedgerValidationError("ticketId path parameter is required");
    const parsed = TransitionTicketRequestSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      throw new LedgerValidationError("Invalid transition request", parsed.error.issues);
    }
    const body: TicketActionResponse = await transitionTradeTicket(ticketId, parsed.data);
    return json(body);
  } catch (error) {
    return errorResponse(error);
  }
}
