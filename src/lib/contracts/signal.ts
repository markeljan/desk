import { z } from "zod";

export type SignalDirection = "LONG" | "SHORT" | "HEDGE" | "WATCH";
export type SignalStatus = "active" | "deliberating" | "ticketed" | "dismissed";

export interface AlphaSignalDocument {
  _id?: string;
  signalId: string;
  ticker: string;
  direction: SignalDirection;
  conviction: number;
  headline: string;
  thesis: string;
  memoryInsights: string[];
  policyFlags: string[];
  sourceDropIds: string[];
  memoryMode: "cognee_live" | "local_graph_fallback";
  llmMode: "claude_live" | "deterministic_fallback";
  status: SignalStatus;
  createdAt: string;
}

export const SignalDirectionSchema = z.enum(["LONG", "SHORT", "HEDGE", "WATCH"]);
export const SignalStatusSchema = z.enum([
  "active",
  "deliberating",
  "ticketed",
  "dismissed",
]);

export const AlphaSignalDocumentSchema = z.object({
  _id: z.string().optional(),
  signalId: z.string().min(1),
  ticker: z.string().min(1).max(12),
  direction: SignalDirectionSchema,
  conviction: z.number().min(0).max(1),
  headline: z.string().min(1),
  thesis: z.string().min(1),
  memoryInsights: z.array(z.string()),
  policyFlags: z.array(z.string()),
  sourceDropIds: z.array(z.string()),
  memoryMode: z.enum(["cognee_live", "local_graph_fallback"]),
  llmMode: z.enum(["claude_live", "deterministic_fallback"]),
  status: SignalStatusSchema,
  createdAt: z.string(),
});

export const SignalCreateRequestSchema = z.object({
  dropId: z.string().min(1).optional(),
  ticker: z.string().min(1).max(12).optional(),
  query: z.string().max(500).optional(),
  forceFallback: z.boolean().optional(),
});
