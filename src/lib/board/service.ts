import { customAlphabet } from "nanoid";
import { z } from "zod";
import {
  ActorIdentitySchema,
  BoardChannelSlugSchema,
  BoardCitationSchema,
  DEFAULT_BOARD_CHANNELS,
  TaskClaimSchema,
  type ActorIdentity,
  type BoardChannelDocument,
  type BoardChannelSlug,
  type BoardGetResponse,
  type BoardMessageDocument,
  type TaskClaim,
} from "@/lib/contracts";
import { getCollections } from "@/lib/db/mongo";
import { addMinutesIso, nowIso, toPlainData } from "@/lib/db/util";
import { DeskHttpError } from "@/lib/ledger/errors";

const messageIdSuffix = customAlphabet("0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ", 14);

/** Task-claim lease length (Vercel Board-style claims expire so stuck agents don't hold work forever). */
export const CLAIM_LEASE_MINUTES = 15;

export class BoardValidationError extends DeskHttpError {
  constructor(message: string, details?: unknown) {
    super(message, 400, "VALIDATION_ERROR", details);
  }
}

export class BoardMessageNotFoundError extends DeskHttpError {
  constructor(messageId: string) {
    super(`Board message ${messageId} not found`, 404, "MESSAGE_NOT_FOUND", { messageId });
  }
}

export class TaskClaimConflictError extends DeskHttpError {
  constructor(message: string, claim: TaskClaim | undefined) {
    super(message, 409, "CLAIM_CONFLICT", { claim });
  }
}

export const PostBoardMessageInputSchema = z.object({
  channelSlug: BoardChannelSlugSchema.optional(),
  parentId: z.string().trim().min(1).nullable().optional(),
  author: ActorIdentitySchema,
  body: z.string().trim().min(1, "body is required").max(20_000),
  citations: z.array(BoardCitationSchema).default([]),
  attachedSignalId: z.string().trim().min(1).optional(),
  attachedTicketId: z.string().trim().min(1).optional(),
  claim: TaskClaimSchema.optional(),
});

export type PostBoardMessageInput = z.input<typeof PostBoardMessageInputSchema>;

function parseOrThrow<S extends z.ZodTypeAny>(schema: S, value: unknown, label: string): z.output<S> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new BoardValidationError(
      `Invalid ${label}: ${parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"} ${i.message}`).join("; ")}`,
      parsed.error.issues
    );
  }
  return parsed.data;
}

function channelOrder(slug: string): number {
  const idx = DEFAULT_BOARD_CHANNELS.findIndex((c) => c.slug === slug);
  return idx === -1 ? Number.MAX_SAFE_INTEGER : idx;
}

/** Channels (stable order) + messages sorted chronologically (createdAt ascending), parentId preserved. */
export async function listChannelsAndMessages(channelSlug?: BoardChannelSlug): Promise<BoardGetResponse> {
  if (channelSlug !== undefined) parseOrThrow(BoardChannelSlugSchema, channelSlug, "channel");
  const collections = await getCollections();
  const [channels, messages] = await Promise.all([
    collections.board_channels.find({}),
    collections.board_messages.find(channelSlug ? { channelSlug } : {}, { sort: { createdAt: 1 } }),
  ]);
  const sortedChannels: BoardChannelDocument[] = [...channels].sort(
    (a, b) => channelOrder(a.slug) - channelOrder(b.slug) || a.slug.localeCompare(b.slug)
  );
  return {
    channels: sortedChannels,
    messages: messages.map((m) => ({ ...m, parentId: m.parentId ?? null, citations: m.citations ?? [] })),
    storageMode: collections.mode,
  };
}

export async function getBoardMessage(messageId: string): Promise<BoardMessageDocument | null> {
  const collections = await getCollections();
  return collections.board_messages.findOne({ messageId });
}

/** Validates (Zod), assigns msg_<nanoid>, and persists a board message or threaded reply. */
export async function postBoardMessage(input: PostBoardMessageInput): Promise<BoardMessageDocument> {
  const data = parseOrThrow(PostBoardMessageInputSchema, input, "board message");
  const collections = await getCollections();

  let channelSlug: BoardChannelSlug = data.channelSlug ?? "desk-equities";
  const parentId = data.parentId ?? null;
  if (parentId) {
    const parent = await collections.board_messages.findOne({ messageId: parentId });
    if (!parent) throw new BoardMessageNotFoundError(parentId);
    // Threads live in their root's channel.
    channelSlug = parent.channelSlug;
  }

  const message: BoardMessageDocument = toPlainData({
    messageId: `msg_${messageIdSuffix()}`,
    channelSlug,
    parentId,
    author: data.author,
    body: data.body,
    citations: data.citations,
    attachedSignalId: data.attachedSignalId,
    attachedTicketId: data.attachedTicketId,
    claim: data.claim,
    createdAt: nowIso(),
  });

  const { insertedId } = await collections.board_messages.insertOne(message);
  return { ...message, _id: insertedId };
}

async function requireMessage(messageId: string): Promise<BoardMessageDocument> {
  if (!messageId || typeof messageId !== "string") throw new BoardValidationError("messageId is required");
  const message = await getBoardMessage(messageId);
  if (!message) throw new BoardMessageNotFoundError(messageId);
  return message;
}

/**
 * Claims a board task with a 15-minute lease. Atomic: the conditional update only matches when the
 * task is unclaimed/open/failed, the lease expired, or the same actor is renewing its own claim.
 */
export async function claimTask(messageId: string, actor: ActorIdentity): Promise<BoardMessageDocument> {
  const claimant = parseOrThrow(ActorIdentitySchema, actor, "actor");
  const existing = await requireMessage(messageId);
  const collections = await getCollections();

  const claimedAt = nowIso();
  const claim: TaskClaim = toPlainData({
    status: "claimed",
    claimedBy: claimant,
    claimedAt,
    leaseExpiresAt: addMinutesIso(claimedAt, CLAIM_LEASE_MINUTES),
  });

  const result = await collections.board_messages.updateOne(
    {
      messageId,
      $or: [
        { claim: { $exists: false } },
        { claim: null },
        { "claim.status": { $in: ["open", "failed"] } },
        { "claim.status": "claimed", "claim.leaseExpiresAt": { $lt: claimedAt } },
        { "claim.status": "claimed", "claim.claimedBy.actorId": claimant.actorId },
      ],
    },
    { $set: { claim } }
  );

  if (result.matchedCount === 0) {
    const current = (await getBoardMessage(messageId))?.claim ?? existing.claim;
    if (current?.status === "completed") {
      throw new TaskClaimConflictError(`Task ${messageId} is already completed`, current);
    }
    throw new TaskClaimConflictError(
      `Task ${messageId} is already claimed by ${current?.claimedBy?.displayName ?? "another actor"} until ${
        current?.leaseExpiresAt ?? "lease expiry"
      }`,
      current
    );
  }

  return { ...existing, claim };
}

/**
 * Marks a board task completed. Allowed for the current claimant, any human, the control plane,
 * or anyone when the task is unclaimed / its lease expired. Idempotent once completed.
 */
export async function completeTask(messageId: string, actor: ActorIdentity): Promise<BoardMessageDocument> {
  const completer = parseOrThrow(ActorIdentitySchema, actor, "actor");
  const existing = await requireMessage(messageId);
  const collections = await getCollections();
  const current = existing.claim;

  if (current?.status === "completed") return existing;

  const now = nowIso();
  const heldByOther =
    current?.status === "claimed" &&
    current.claimedBy &&
    current.claimedBy.actorId !== completer.actorId &&
    (!current.leaseExpiresAt || current.leaseExpiresAt >= now);
  if (heldByOther && completer.kind === "coder_agent") {
    throw new TaskClaimConflictError(
      `Task ${messageId} is claimed by ${current?.claimedBy?.displayName}; only the claimant, a human, or the control plane can complete it`,
      current
    );
  }

  const claim: TaskClaim = toPlainData({
    status: "completed",
    claimedBy: current?.claimedBy ?? completer,
    claimedAt: current?.claimedAt ?? now,
    leaseExpiresAt: current?.leaseExpiresAt,
  });

  await collections.board_messages.updateOne(
    { messageId, "claim.status": { $ne: "completed" } },
    { $set: { claim } }
  );
  return { ...existing, claim };
}
