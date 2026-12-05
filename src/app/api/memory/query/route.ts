import { queryMemory } from "@/lib/cognee/client";
import { MemoryRequestSchema, readJson, routeError } from "@/lib/pipeline/http";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const input = MemoryRequestSchema.parse(await readJson(request));
    return Response.json(await queryMemory(input));
  } catch (error) {
    return routeError(error, "Graph memory is unavailable.");
  }
}
