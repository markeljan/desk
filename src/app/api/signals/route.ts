import { SignalCreateRequestSchema } from "@/lib/contracts/signal";
import { getCollections } from "@/lib/db/mongo";
import { readJson, routeError } from "@/lib/pipeline/http";
import { createSignal } from "@/lib/pipeline/signal-service";
import { withDeskAccess } from "@/lib/auth/access";

export const runtime = "nodejs";

async function handleGET() {
  try {
    const { signals } = await getCollections();
    return Response.json({ signals: await signals.find({}, { sort: { createdAt: -1, signalId: 1 } }) });
  } catch (error) {
    return routeError(error, "Signals are unavailable.");
  }
}

async function handlePOST(request: Request) {
  try {
    const input = SignalCreateRequestSchema.parse(await readJson(request));
    const signal = await createSignal(input);
    if (!signal) return Response.json({ error: "No matching drop or ticker was found." }, { status: 404 });
    return Response.json({ signal }, { status: 201 });
  } catch (error) {
    return routeError(error, "The signal could not be synthesized.");
  }
}

export const GET = withDeskAccess(handleGET);
export const POST = withDeskAccess(handlePOST);
