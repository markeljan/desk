import type { EventsGetResponse } from "@/lib/contracts";
import { errorResponse, json } from "@/lib/ledger/http";
import { listFinancialEvents } from "@/lib/ledger/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/events[?ticketId=tkt_...][&verify=true] -> EventsGetResponse (+ SHA-256 chain verification) */
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const ticketId = params.get("ticketId")?.trim() || undefined;
    const verifyParam = (params.get("verify") ?? "").toLowerCase();
    const verify = verifyParam === "true" || verifyParam === "1";
    const body: EventsGetResponse = await listFinancialEvents({ ticketId, verify });
    return json(body);
  } catch (error) {
    return errorResponse(error);
  }
}
