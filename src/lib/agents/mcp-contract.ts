import { z } from "zod";
import {
  BoardChannelSlugSchema,
  BoardCitationSchema,
  IngestRequestSchema,
  ProposeTicketRequestSchema,
  type ActorIdentity,
} from "@/lib/contracts";

export const deskToolInputs = {
  ingest_data_drop: IngestRequestSchema.omit({ submittedBy: true }),
  recall_desk_memory: z.object({
    query: z.string().trim().min(1).max(2000),
    topK: z.number().int().min(1).max(20).optional(),
    datasetName: z.string().min(1).max(128).optional(),
    forceFallback: z.boolean().optional(),
  }),
  post_board_update: z.object({
    channelSlug: BoardChannelSlugSchema.default("desk-equities"),
    body: z.string().trim().min(1).max(4000),
    parentId: z.string().min(1).nullable().optional(),
    citations: z.array(BoardCitationSchema).max(20).optional(),
    attachedSignalId: z.string().min(1).optional(),
    attachedTicketId: z.string().min(1).optional(),
  }),
  claim_task: z.object({ messageId: z.string().min(1) }),
  propose_trade_ticket: ProposeTicketRequestSchema.omit({ actor: true, policyChecks: true }),
};

export type DeskToolName = keyof typeof deskToolInputs;

export function deskToolRequest(tool: DeskToolName, input: unknown, actor: ActorIdentity) {
  switch (tool) {
    case "ingest_data_drop":
      return { path: "/api/ingest", body: { ...deskToolInputs[tool].parse(input), submittedBy: actor } };
    case "recall_desk_memory":
      return { path: "/api/memory/query", body: deskToolInputs[tool].parse(input) };
    case "post_board_update":
      return { path: "/api/board", body: { ...deskToolInputs[tool].parse(input), action: "post", author: actor } };
    case "claim_task":
      return { path: "/api/board", body: { ...deskToolInputs[tool].parse(input), action: "claim", author: actor } };
    case "propose_trade_ticket":
      return { path: "/api/tickets", body: { ...deskToolInputs[tool].parse(input), actor } };
  }
}
