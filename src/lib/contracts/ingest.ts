import { z } from "zod";
import { ActorIdentity, ActorIdentitySchema } from "./board";

export type SourceConnectorType =
  | "ems_fix_blotter"
  | "firm_policy"
  | "market_wire"
  | "you_news"
  | "file_upload"
  | "agent_stream";

export type IngestFormat = "csv" | "json" | "text" | "markdown" | "fix";

export interface IngestRequest {
  sourceType: SourceConnectorType;
  sourceName: string;
  format: IngestFormat;
  rawPayload: string | Record<string, unknown> | Array<Record<string, unknown>>;
  submittedBy: ActorIdentity;
  metadata?: Record<string, unknown>;
}

export interface SanitizationReport {
  piiRedactedCount: number;
  promptInjectionFlags: string[];
  normalizedRecordsCount: number;
  extractedTickers: string[];
  warnings: string[];
}

export interface MemorySyncMeta {
  provider: "cognee_live" | "local_graph_fallback";
  datasetName: string;
  status: "indexed" | "fallback_indexed" | "failed";
  syncedAt: string;
  latencyMs: number;
}

export interface SanitizedDropDocument {
  _id?: string;
  dropId: string;
  sourceType: SourceConnectorType;
  sourceName: string;
  contentHash: string;
  rawPreview: string;
  sanitizedText: string;
  structuredRecords: Array<Record<string, unknown>>;
  tickers: string[];
  sanitization: SanitizationReport;
  memorySync: MemorySyncMeta;
  submittedBy: ActorIdentity;
  createdAt: string;
}

export const SourceConnectorTypeSchema = z.enum([
  "ems_fix_blotter",
  "firm_policy",
  "market_wire",
  "you_news",
  "file_upload",
  "agent_stream",
]);

export const IngestFormatSchema = z.enum(["csv", "json", "text", "markdown", "fix"]);

export const IngestRequestSchema = z.object({
  sourceType: SourceConnectorTypeSchema,
  sourceName: z.string().min(1).max(200),
  format: IngestFormatSchema,
  rawPayload: z.union([
    z.string(),
    z.record(z.unknown()),
    z.array(z.record(z.unknown())),
  ]),
  submittedBy: ActorIdentitySchema,
  metadata: z.record(z.unknown()).optional(),
});

export const SanitizationReportSchema = z.object({
  piiRedactedCount: z.number().int().nonnegative(),
  promptInjectionFlags: z.array(z.string()),
  normalizedRecordsCount: z.number().int().nonnegative(),
  extractedTickers: z.array(z.string()),
  warnings: z.array(z.string()),
});
