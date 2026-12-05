import type { SanitizedDropDocument } from "./ingest";
import type { AlphaSignalDocument } from "./signal";
import type { BoardChannelDocument, BoardMessageDocument } from "./board";
import type { FinancialEventDocument, TradeTicketDocument } from "./financial-event";

export const COLLECTION_NAMES = {
  DATA_DROPS: "data_drops",
  SIGNALS: "signals",
  BOARD_CHANNELS: "board_channels",
  BOARD_MESSAGES: "board_messages",
  TRADE_TICKETS: "trade_tickets",
  FINANCIAL_EVENTS: "financial_events",
} as const;

export type CollectionName = (typeof COLLECTION_NAMES)[keyof typeof COLLECTION_NAMES];

export const COLLECTION_INDEX_SPECS: Record<
  CollectionName,
  Array<{ key: Record<string, 1 | -1>; unique?: boolean }>
> = {
  data_drops: [
    { key: { createdAt: -1 } },
    { key: { tickers: 1, createdAt: -1 } },
    { key: { sourceType: 1 } },
    { key: { contentHash: 1 } },
  ],
  signals: [
    { key: { createdAt: -1 } },
    { key: { ticker: 1 } },
    { key: { status: 1 } },
  ],
  board_channels: [{ key: { slug: 1 }, unique: true }],
  board_messages: [
    { key: { channelSlug: 1, createdAt: 1 } },
    { key: { parentId: 1, createdAt: 1 } },
  ],
  trade_tickets: [
    { key: { ticketId: 1 }, unique: true },
    { key: { status: 1, updatedAt: -1 } },
    { key: { ticker: 1 } },
  ],
  financial_events: [
    { key: { ticketId: 1, sequence: 1 }, unique: true },
    { key: { timestamp: -1 } },
  ],
};

export type StorageMode = "mongodb_live" | "memory_fallback";

export interface FindOptions {
  sort?: Record<string, 1 | -1>;
  limit?: number;
}

export interface DeskCollection<T extends object> {
  find(filter?: Record<string, unknown>, options?: FindOptions): Promise<T[]>;
  findOne(filter: Record<string, unknown>, options?: FindOptions): Promise<T | null>;
  insertOne(doc: T): Promise<{ insertedId: string }>;
  updateOne(
    filter: Record<string, unknown>,
    update: { $set?: Partial<T>; $push?: Record<string, unknown> },
    options?: { upsert?: boolean }
  ): Promise<{ matchedCount: number; modifiedCount: number }>;
  deleteMany(filter?: Record<string, unknown>): Promise<{ deletedCount: number }>;
  countDocuments(filter?: Record<string, unknown>): Promise<number>;
}

export interface DeskCollections {
  mode: StorageMode;
  data_drops: DeskCollection<SanitizedDropDocument>;
  signals: DeskCollection<AlphaSignalDocument>;
  board_channels: DeskCollection<BoardChannelDocument>;
  board_messages: DeskCollection<BoardMessageDocument>;
  trade_tickets: DeskCollection<TradeTicketDocument>;
  financial_events: DeskCollection<FinancialEventDocument>;
}
