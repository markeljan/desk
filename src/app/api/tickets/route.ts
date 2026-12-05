import {
  FinancialEventTypeSchema,
  ProposeTicketRequestSchema,
  type TicketActionResponse,
  type TicketsGetResponse,
} from "@/lib/contracts";
import { LedgerValidationError } from "@/lib/ledger/errors";
import { errorResponse, json, readJsonBody } from "@/lib/ledger/http";
import { listTradeTickets, proposeTradeTicket } from "@/lib/ledger/service";
import { withDeskAccess } from "@/lib/auth/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/tickets[?status=DELIBERATED&ticker=NVDA] -> TicketsGetResponse (updatedAt desc) */
async function handleGET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const statusParam = params.get("status");
    let status: TicketsGetResponse["tickets"][number]["status"] | undefined;
    if (statusParam) {
      const parsed = FinancialEventTypeSchema.safeParse(statusParam);
      if (!parsed.success) throw new LedgerValidationError(`Unknown status "${statusParam}"`);
      status = parsed.data;
    }
    const body: TicketsGetResponse = await listTradeTickets({ status, ticker: params.get("ticker") ?? undefined });
    return json(body);
  } catch (error) {
    return errorResponse(error);
  }
}

/** POST /api/tickets (ProposeTicketRequestSchema) -> 201 TicketActionResponse */
async function handlePOST(request: Request) {
  try {
    const parsed = ProposeTicketRequestSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      throw new LedgerValidationError("Invalid trade ticket proposal", parsed.error.issues);
    }
    const body: TicketActionResponse = await proposeTradeTicket(parsed.data);
    return json(body, 201);
  } catch (error) {
    return errorResponse(error);
  }
}

export const GET = withDeskAccess(handleGET);
export const POST = withDeskAccess(handlePOST);
