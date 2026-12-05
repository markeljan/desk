import { nanoid } from "nanoid";
import { addAndCognify } from "@/lib/cognee/client";
import type { IngestRequest, SanitizedDropDocument } from "@/lib/contracts/ingest";
import { getCollections } from "@/lib/db/mongo";
import { getEnv } from "@/lib/env";
import { DropParseError, parsePayload } from "./parsers";
import { sanitizeDrop, sanitizeText } from "./sanitizer";

type IngestResult = { drop: SanitizedDropDocument; deduplicated: boolean };
const processState = globalThis as typeof globalThis & { deskIngests?: Map<string, Promise<IngestResult>> };
const pending = processState.deskIngests ??= new Map();

export async function ingestDrop(request: IngestRequest, opts: { forceFallback?: boolean } = {}): Promise<IngestResult> {
  const sanitized = sanitizeDrop(parsePayload(request.format, request.rawPayload));
  if (!sanitized.sanitizedText) throw new DropParseError("The data drop contains no indexable content.");
  const { contentHash } = sanitized;
  const active = pending.get(contentHash);
  if (active) return { drop: (await active).drop, deduplicated: true };

  async function persist(): Promise<IngestResult> {
    const { data_drops } = await getCollections();
    const { demoFallbackEnabled, cogneeDatasetName } = getEnv();
    const existing = await data_drops.findOne({ contentHash });
    if (existing && existing.memorySync.status !== "failed") return { drop: existing, deduplicated: true };

    const clean = (value: string) => sanitizeText(value).text;
    const actor = request.submittedBy;
    const createdAt = new Date().toISOString();
    const localAvailable = demoFallbackEnabled || opts.forceFallback;
    let drop: SanitizedDropDocument = existing ?? {
      ...sanitized,
      // Mongo's built-in unique _id also protects concurrent inserts in other processes.
      _id: contentHash,
      dropId: `drop_${nanoid()}`,
      sourceType: request.sourceType,
      sourceName: clean(request.sourceName),
      tickers: sanitized.sanitization.extractedTickers,
      submittedBy: {
        ...actor,
        actorId: clean(actor.actorId),
        displayName: clean(actor.displayName),
        coderWorkspace: actor.coderWorkspace && {
          ...actor.coderWorkspace,
          workspaceId: clean(actor.coderWorkspace.workspaceId),
          templateName: clean(actor.coderWorkspace.templateName),
        },
      },
      createdAt,
      memorySync: {
        provider: localAvailable ? "local_graph_fallback" : "cognee_live",
        status: localAvailable ? "fallback_indexed" : "failed",
        datasetName: cogneeDatasetName,
        syncedAt: createdAt,
        latencyMs: 0,
      },
    };

    if (!existing) {
      try {
        const { insertedId } = await data_drops.insertOne(drop);
        drop = { ...drop, _id: insertedId };
      } catch (error) {
        if (typeof error !== "object" || !error || !("code" in error) || error.code !== 11000) throw error;
        const winner = await data_drops.findOne({ contentHash });
        if (!winner) throw error;
        return { drop: winner, deduplicated: true };
      }
    }

    const memorySync = await addAndCognify(drop.dropId, drop.sanitizedText, opts);
    await data_drops.updateOne({ dropId: drop.dropId }, { $set: { memorySync } });
    return { drop: { ...drop, memorySync }, deduplicated: Boolean(existing) };
  }

  const operation = persist();
  pending.set(contentHash, operation);
  try {
    return await operation;
  } finally {
    pending.delete(contentHash);
  }
}
