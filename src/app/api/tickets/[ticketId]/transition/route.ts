import { TransitionTicketRequestSchema, type TicketActionResponse } from "@/lib/contracts";
import { getEnv } from "@/lib/env";
import { ForbiddenActorError, LedgerValidationError } from "@/lib/ledger/errors";
import { errorResponse, json, readJsonBody } from "@/lib/ledger/http";
import { transitionTradeTicket } from "@/lib/ledger/service";
import { withDeskAccess } from "@/lib/auth/access";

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
async function handlePOST(request: Request, context: { params: Promise<{ ticketId: string }> }) {
  try {
    const { ticketId } = await context.params;
    if (!ticketId) throw new LedgerValidationError("ticketId path parameter is required");
    const parsed = TransitionTicketRequestSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      throw new LedgerValidationError("Invalid transition request", parsed.error.issues);
    }

    // Defense-in-depth: requests carrying Coder workspace / MCP headers can never spoof human approval or execution.
    const fromWorkspaceBoundary =
      Boolean(request.headers.get("X-Desk-MCP-Secret")) ||
      Boolean(request.headers.get("Coder-Workspace"));
    if (
      fromWorkspaceBoundary &&
      (parsed.data.eventType === "APPROVED" || parsed.data.eventType === "EXECUTED")
    ) {
      throw new ForbiddenActorError(
        `Policy §3.3 violation: Coder workspace boundary headers cannot emit ${parsed.data.eventType} events`,
        parsed.data.actor,
        parsed.data.eventType,
      );
    }

    // When real brokerage execution is enabled, require explicit operator confirmation header.
    if (
      parsed.data.eventType === "APPROVED" &&
      getEnv().brokerageAdapter === "robinhood_mcp" &&
      request.headers.get("X-Desk-PM-Confirmation") !== "human-pm-approved"
    ) {
      throw new ForbiddenActorError(
        "Policy §3.3 violation: live robinhood_mcp approval requires X-Desk-PM-Confirmation header",
        parsed.data.actor,
        parsed.data.eventType,
      );
    }

    const body: TicketActionResponse = await transitionTradeTicket(ticketId, parsed.data);
    return json(body);
  } catch (error) {
    return errorResponse(error);
  }
}

export const POST = withDeskAccess(handlePOST);
