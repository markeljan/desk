import { createHash } from "node:crypto";
import { nanoid } from "nanoid";
import type { z } from "zod";
import type {
  BoardMessageDocument,
  BoardPostRequest,
  BoardPostResponse,
  DeskCollections,
  FinancialEventDocument,
  MemoryQueryRequest,
  MemoryQueryResponse,
  ProposeTicketRequestSchema,
  TicketActionResponse,
  TradeTicketDocument,
  TransitionTicketRequestSchema,
} from "@/lib/contracts";
import { INTERNAL_LIVE_HEADER, isGuestAccess } from "@/lib/auth/access";
import { internalLiveToken } from "@/lib/auth/session";
import { getEnv } from "@/lib/env";

type ProposeTicketRequest = z.output<typeof ProposeTicketRequestSchema>;
type TransitionTicketRequest = z.output<typeof TransitionTicketRequestSchema>;

export class DeliberationError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export function controlPlaneOrigin(requestUrl: string): string {
  const configured = new URL(getEnv().appUrl);
  const request = new URL(requestUrl);
  const loopback = ["localhost", "127.0.0.1", "[::1]", "[::]", "0.0.0.0"];
  // Never use an arbitrary Host header as a server-side fetch destination;
  // allow any loopback port (including wildcard bind addresses) so local demos on 3001/3000 work cleanly.
  if (request.protocol === configured.protocol &&
    loopback.includes(request.hostname) && loopback.includes(configured.hostname)) {
    if (request.hostname === "[::]" || request.hostname === "0.0.0.0") {
      return `${request.protocol}//127.0.0.1${request.port ? `:${request.port}` : ""}`;
    }
    return request.origin;
  }
  if (
    request.protocol === "https:" &&
    configured.protocol === "https:" &&
    request.hostname.endsWith(".vercel.app") &&
    configured.hostname.endsWith(".vercel.app")
  ) {
    return request.origin;
  }
  return configured.origin;
}

export async function controlPlanePost(origin: string, path: string, body: unknown): Promise<Response> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  // Loopback writes keep the caller's live access; guests stay in safe fallback mode.
  const liveToken = isGuestAccess() ? null : internalLiveToken();
  if (liveToken) headers[INTERNAL_LIVE_HEADER] = liveToken;
  return fetch(`${origin}${path}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(getEnv().adapterTimeoutMs),
    redirect: "error",
    cache: "no-store",
  });
}

async function remoteWrite<T>(origin: string | undefined, path: string, body: unknown): Promise<T | undefined> {
  if (!origin) return undefined;
  let response: Response;
  try {
    response = await controlPlanePost(origin, path, body);
  } catch (error) {
    const { cause } = error as { cause?: { code?: string } };
    // A write timeout is ambiguous: never retry it against storage directly.
    if (cause?.code && ["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN"].includes(cause.code)) return undefined;
    throw new DeliberationError(502, `Desk write failed at ${path}.`);
  }
  if (
    (response.status === 404 || response.status === 401) &&
    !response.headers.get("Content-Type")?.includes("application/json")
  ) {
    return undefined; // Next.js route absent in isolated lane, or Vercel deployment protection wall on self-fetch.
  }
  if (!response.ok) throw new DeliberationError(502, `Desk rejected write at ${path} (${response.status}).`);
  return response.json() as Promise<T>;
}

export async function remoteMemory(origin: string | undefined, body: MemoryQueryRequest) {
  if (!origin) return undefined;
  try {
    const response = await controlPlanePost(origin, "/api/memory/query", body);
    if (response.ok) {
      const result = (await response.json()) as MemoryQueryResponse;
      if (Array.isArray(result.citations) && typeof result.answer === "string" &&
        (result.provider === "local_graph_fallback" || (!body.forceFallback && result.provider === "cognee_live"))) {
        return result;
      }
    }
  } catch {
    // Memory reads can safely fall back to local data drops.
  }
  return undefined;
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value === null || typeof value !== "object") return value;
  const record = value as Record<string, unknown>;
  return Object.fromEntries(Object.keys(record).sort().map((key) => [key, canonicalize(record[key])]));
}

function hashEvent(payload: Omit<FinancialEventDocument, "_id" | "eventHash">): FinancialEventDocument {
  return {
    ...payload,
    eventHash: createHash("sha256").update(JSON.stringify(canonicalize(payload))).digest("hex"),
  };
}

export function createDeskWrites(collections: DeskCollections, origin?: string) {
  let boardMode: "http" | "collections" | undefined;
  let ticketMode: "http" | "collections" | undefined;

  return {
    async board(request: BoardPostRequest & { author: NonNullable<BoardPostRequest["author"]> }) {
      if (boardMode !== "collections") {
        const result = await remoteWrite<BoardPostResponse>(origin, "/api/board", request);
        if (result) {
          boardMode = "http";
          return result.message;
        }
        if (boardMode === "http") throw new DeliberationError(502, "Desk board became unavailable.");
        boardMode = "collections";
      }
      const { action, author } = request;
      if (action === "claim" || action === "complete") {
        const message = await collections.board_messages.findOne({ messageId: request.messageId });
        const now = new Date();
        if (!message) throw new DeliberationError(404, "Board claim not found.");
        if (action === "complete" && message.claim?.claimedBy?.actorId !== author.actorId) {
          throw new DeliberationError(409, "Board claim is not held by this actor.");
        }
        const claim: BoardMessageDocument["claim"] = action === "claim"
          ? {
              status: "claimed",
              claimedBy: author,
              claimedAt: now.toISOString(),
              leaseExpiresAt: new Date(now.getTime() + 15 * 60_000).toISOString(),
            }
          : { ...message.claim, status: "completed" };
        await collections.board_messages.updateOne({ messageId: message.messageId }, { $set: { claim } });
        return { ...message, claim };
      }
      const message: BoardMessageDocument = {
        messageId: `msg_${nanoid()}`,
        channelSlug: request.channelSlug ?? "desk-equities",
        parentId: request.parentId ?? null,
        author,
        body: request.body ?? "",
        citations: request.citations ?? [],
        ...(request.attachedSignalId && { attachedSignalId: request.attachedSignalId }),
        ...(request.attachedTicketId && { attachedTicketId: request.attachedTicketId }),
        createdAt: new Date().toISOString(),
      };
      await collections.board_messages.insertOne(message);
      return message;
    },

    async propose(request: ProposeTicketRequest): Promise<TicketActionResponse> {
      const result = await remoteWrite<TicketActionResponse>(origin, "/api/tickets", request);
      if (result) {
        ticketMode = "http";
        return result;
      }
      ticketMode = "collections";
      const timestamp = new Date().toISOString();
      const event = hashEvent({
        eventId: `fevt_${nanoid()}`,
        ticketId: `tkt_${nanoid()}`,
        sequence: 1,
        eventType: "PROPOSED",
        actor: request.actor,
        orderSpec: request.orderSpec,
        rationale: request.rationale,
        policyChecks: request.policyChecks,
        provenance: request.provenance,
        prevEventHash: "GENESIS",
        timestamp,
      });
      const ticket: TradeTicketDocument = {
        ticketId: event.ticketId,
        status: "PROPOSED",
        ticker: event.orderSpec.ticker,
        orderSpec: event.orderSpec,
        proposedBy: event.actor,
        signalId: event.provenance.signalId,
        channelSlug: request.channelSlug,
        ...(request.threadRootMessageId && { threadRootMessageId: request.threadRootMessageId }),
        latestEventId: event.eventId,
        latestEventHash: event.eventHash,
        eventCount: event.sequence,
        policyChecks: event.policyChecks,
        provenance: event.provenance,
        rationale: event.rationale,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      await collections.financial_events.insertOne(event);
      await collections.trade_tickets.insertOne(ticket);
      return { ticket, event, storageMode: collections.mode };
    },

    async deliberate(
      proposal: TicketActionResponse,
      request: Pick<TransitionTicketRequest, "actor" | "rationale" | "orderSpec" | "policyChecks" | "provenance">,
    ): Promise<TicketActionResponse> {
      const { ticket, event: prior } = proposal;
      if (ticketMode === "http") {
        const result = await remoteWrite<TicketActionResponse>(
          origin, `/api/tickets/${encodeURIComponent(ticket.ticketId)}/transition`,
          { ...request, eventType: "DELIBERATED", autoExecuteOnApprove: false },
        );
        if (!result) throw new DeliberationError(502, "Desk ticket engine became unavailable.");
        return result;
      }
      const event = hashEvent({
        eventId: `fevt_${nanoid()}`,
        ticketId: ticket.ticketId,
        sequence: prior.sequence + 1,
        eventType: "DELIBERATED",
        actor: request.actor,
        orderSpec: { ...ticket.orderSpec, ...request.orderSpec },
        rationale: request.rationale,
        policyChecks: request.policyChecks ?? ticket.policyChecks,
        provenance: { ...ticket.provenance, ...request.provenance },
        prevEventHash: prior.eventHash,
        timestamp: new Date().toISOString(),
      });
      const update = {
        status: event.eventType,
        orderSpec: event.orderSpec,
        deliberatedBy: event.actor,
        rationale: event.rationale,
        policyChecks: event.policyChecks,
        provenance: event.provenance,
        latestEventId: event.eventId,
        latestEventHash: event.eventHash,
        eventCount: event.sequence,
        updatedAt: event.timestamp,
      };
      await collections.financial_events.insertOne(event);
      const changed = await collections.trade_tickets.updateOne(
        { ticketId: ticket.ticketId, status: "PROPOSED" }, { $set: update },
      );
      if (!changed.matchedCount) throw new DeliberationError(409, "Desk ticket is no longer proposed.");
      return { ticket: { ...ticket, ...update }, event, storageMode: collections.mode };
    },
  };
}
