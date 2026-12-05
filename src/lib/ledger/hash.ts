import { createHash } from "node:crypto";
import {
  ALLOWED_TRANSITIONS,
  type ChainVerificationResult,
  type FinancialEventDocument,
} from "@/lib/contracts";

export const GENESIS_HASH = "GENESIS";

/** Everything that is covered by `eventHash` (all fields except storage `_id` and the hash itself). */
export type FinancialEventHashPayload = Omit<FinancialEventDocument, "_id" | "eventHash">;

/**
 * Canonical, deterministic JSON serialization:
 *  - object keys sorted recursively (code-unit order)
 *  - `undefined` object members omitted, `undefined` array items -> null (same as JSON.stringify)
 *  - non-finite numbers -> null, Dates -> ISO strings, bigint -> decimal string
 * Two structurally equal payloads always serialize to the same bytes regardless of key order.
 */
export function canonicalJson(value: unknown): string {
  return serialize(value, true) ?? "null";
}

function serialize(value: unknown, topLevel = false): string | undefined {
  if (value === null) return "null";
  switch (typeof value) {
    case "undefined":
    case "function":
    case "symbol":
      return topLevel ? "null" : undefined;
    case "boolean":
      return value ? "true" : "false";
    case "number":
      return Number.isFinite(value) ? JSON.stringify(value) : "null";
    case "bigint":
      return JSON.stringify(value.toString());
    case "string":
      return JSON.stringify(value);
    default:
      break;
  }

  if (value instanceof Date) return JSON.stringify(value.toISOString());

  if (Array.isArray(value)) {
    return `[${value.map((item) => serialize(item) ?? "null").join(",")}]`;
  }

  const record = value as Record<string, unknown>;
  if (typeof (record as { toJSON?: unknown }).toJSON === "function") {
    return serialize((record as { toJSON: () => unknown }).toJSON(), topLevel);
  }

  const parts: string[] = [];
  for (const key of Object.keys(record).sort()) {
    const serialized = serialize(record[key]);
    if (serialized !== undefined) parts.push(`${JSON.stringify(key)}:${serialized}`);
  }
  return `{${parts.join(",")}}`;
}

export function sha256Hex(input: string): string {
  return createHash("sha256").update(input, "utf8").digest("hex");
}

/**
 * SHA-256 over the canonical JSON of the event payload. `_id` and `eventHash` are excluded
 * even if present, so a stored document can be passed directly for re-verification.
 */
export function computeEventHash(
  payload: FinancialEventHashPayload | (FinancialEventHashPayload & { _id?: unknown; eventHash?: unknown })
): string {
  const { _id: _ignoredId, eventHash: _ignoredHash, ...covered } = payload as Record<string, unknown>;
  return sha256Hex(canonicalJson(covered));
}

function shortHash(hash: unknown): string {
  return typeof hash === "string" ? `${hash.slice(0, 12)}…` : String(hash);
}

/**
 * Verifies the immutable ledger:
 *  1. per ticket, sequences are contiguous 1..n
 *  2. sequence 1 links to GENESIS, every later event links to the previous event's eventHash
 *  3. every event's recomputed SHA-256 matches its stored eventHash (detects any field tampering)
 *  4. each link is a legal state transition (PROPOSED -> DELIBERATED -> APPROVED -> EXECUTED ...)
 */
export function verifyEventChain(events: FinancialEventDocument[]): ChainVerificationResult {
  if (events.length === 0) {
    return { valid: true, checkedCount: 0, brokenEventIds: [], detail: "No financial events to verify" };
  }

  const byTicket = new Map<string, FinancialEventDocument[]>();
  for (const event of events) {
    const list = byTicket.get(event.ticketId) ?? [];
    list.push(event);
    byTicket.set(event.ticketId, list);
  }

  const broken = new Set<string>();
  const problems: string[] = [];
  const flag = (event: FinancialEventDocument, reason: string) => {
    broken.add(event.eventId);
    problems.push(`${event.eventId} (${event.ticketId} #${event.sequence} ${event.eventType}): ${reason}`);
  };

  for (const [, ticketEvents] of byTicket) {
    const ordered = [...ticketEvents].sort((a, b) => a.sequence - b.sequence);
    ordered.forEach((event, index) => {
      const expectedSequence = index + 1;
      if (event.sequence !== expectedSequence) {
        flag(event, `non-contiguous sequence (expected ${expectedSequence}, found ${event.sequence})`);
      }

      if (index === 0) {
        if (event.prevEventHash !== GENESIS_HASH) {
          flag(event, `first event must link to ${GENESIS_HASH} (found ${shortHash(event.prevEventHash)})`);
        }
        if (event.eventType !== "PROPOSED") {
          flag(event, `first event must be PROPOSED (found ${event.eventType})`);
        }
      } else {
        const previous = ordered[index - 1];
        if (event.prevEventHash !== previous.eventHash) {
          flag(
            event,
            `prevEventHash ${shortHash(event.prevEventHash)} does not match ${previous.eventId}.eventHash ${shortHash(
              previous.eventHash
            )}`
          );
        }
        const allowed = ALLOWED_TRANSITIONS[previous.eventType] ?? [];
        if (!allowed.includes(event.eventType)) {
          flag(event, `illegal transition ${previous.eventType} -> ${event.eventType}`);
        }
      }

      let recomputed: string;
      try {
        recomputed = computeEventHash(event);
      } catch (error) {
        flag(event, `payload could not be hashed (${(error as Error).message})`);
        return;
      }
      if (recomputed !== event.eventHash) {
        flag(event, `eventHash mismatch (stored ${shortHash(event.eventHash)}, recomputed ${shortHash(recomputed)})`);
      }
    });
  }

  const brokenEventIds = [...broken];
  if (brokenEventIds.length === 0) {
    return {
      valid: true,
      checkedCount: events.length,
      brokenEventIds,
      detail: `SHA-256 hash chain intact: ${events.length} event(s) across ${byTicket.size} ticket(s) verified from GENESIS`,
    };
  }
  return {
    valid: false,
    checkedCount: events.length,
    brokenEventIds,
    detail: `Hash chain BROKEN: ${brokenEventIds.length} of ${events.length} event(s) failed verification — ${problems.join("; ")}`,
  };
}
