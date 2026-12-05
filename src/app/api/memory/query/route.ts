import { queryMemory } from "@/lib/cognee/client";
import { MemoryRequestSchema, readJson, routeError } from "@/lib/pipeline/http";
import { withDeskAccess } from "@/lib/auth/access";

export const runtime = "nodejs";

async function handlePOST(request: Request) {
  try {
    const input = MemoryRequestSchema.parse(await readJson(request));
    return Response.json(await queryMemory(input));
  } catch (error) {
    return routeError(error, "Graph memory is unavailable.");
  }
}

export const POST = withDeskAccess(handlePOST);
