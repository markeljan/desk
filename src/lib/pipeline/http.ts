import { z } from "zod";
import { ActorIdentitySchema } from "@/lib/contracts/board";
import type { ConnectorIngestRequest, MemoryQueryRequest } from "@/lib/contracts/api";
import { DropParseError } from "./parsers";

export const ConnectorRequestSchema: z.ZodType<ConnectorIngestRequest> = z.object({
  connector: z.enum(["ems_fix_blotter", "firm_policy", "market_wire", "you_news"]),
  query: z.string().trim().max(500).optional(),
  submittedBy: ActorIdentitySchema.optional(),
  forceFallback: z.boolean().optional(),
});

export const MemoryRequestSchema: z.ZodType<MemoryQueryRequest> = z.object({
  query: z.string().trim().min(1).max(4000),
  topK: z.number().int().min(1).max(50).optional(),
  datasetName: z.string().trim().min(1).max(200).optional(),
  forceFallback: z.boolean().optional(),
});

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new DropParseError("The request body must contain valid JSON.");
  }
}

export function routeError(error: unknown, serviceMessage: string): Response {
  if (error instanceof DropParseError) return Response.json({ error: error.message }, { status: 400 });
  if (error instanceof z.ZodError) {
    return Response.json({ error: "Invalid request fields.", fields: [...new Set(error.issues.map(({ path }) => path.join(".").slice(0, 100)))] }, { status: 400 });
  }
  return Response.json({ error: serviceMessage }, { status: 503 });
}
