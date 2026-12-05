import {
  MongoClient,
  ObjectId,
  type Collection,
  type Db,
  type Document,
  type Filter,
  type UpdateFilter,
} from "mongodb";
import {
  COLLECTION_INDEX_SPECS,
  COLLECTION_NAMES,
  DEFAULT_BOARD_CHANNELS,
  type AlphaSignalDocument,
  type BoardChannelDocument,
  type BoardMessageDocument,
  type CollectionName,
  type DeskCollection,
  type DeskCollections,
  type FinancialEventDocument,
  type FindOptions,
  type SanitizedDropDocument,
  type StorageMode,
  type TradeTicketDocument,
} from "@/lib/contracts";
import { isGuestAccess } from "@/lib/auth/access";
import { getEnv } from "@/lib/env";
import { MemoryDeskCollection } from "./memory";
import { errorMessage, withTimeout } from "./util";

/**
 * MongoDB Atlas system of record with a transparent in-memory demo fallback.
 *
 * Public contract (frozen, used by Lanes 1-3):
 *   getCollections(): Promise<DeskCollections>
 *   getDbMode(): Promise<{ mode: StorageMode; detail: string; latencyMs?: number }>
 *   resetCollectionsForDemo(): Promise<void>
 */

/** Collections wiped by the demo reset (board_channels is re-seeded, never wiped). */
export const DEMO_RESET_COLLECTIONS = [
  COLLECTION_NAMES.DATA_DROPS,
  COLLECTION_NAMES.SIGNALS,
  COLLECTION_NAMES.BOARD_MESSAGES,
  COLLECTION_NAMES.TRADE_TICKETS,
  COLLECTION_NAMES.FINANCIAL_EVENTS,
] as const;

export class DatabaseUnavailableError extends Error {
  readonly status = 503;
  readonly code = "DATABASE_UNAVAILABLE";
  constructor(message: string) {
    super(message);
    this.name = "DatabaseUnavailableError";
  }
}

export interface DbStatus {
  mode: StorageMode;
  detail: string;
  latencyMs?: number;
  /** false when live Atlas is configured but not answering (or still connecting). */
  healthy: boolean;
  /** Exact reason the in-memory fallback is active, when it is. */
  fallbackReason?: string;
  database?: string;
}

interface DeskDbState {
  collections: DeskCollections | null;
  initPromise: Promise<DeskCollections> | null;
  client: MongoClient | null;
  db: Db | null;
  fallbackReason: string | null;
  /** true when the fallback was caused by a failed live connection (retried on demo reset). */
  fallbackFromConnectFailure: boolean;
  indexesEnsured: boolean;
  connectLatencyMs?: number;
  connectedAt?: string;
}

const globalForDesk = globalThis as unknown as {
  __deskDbState?: DeskDbState;
  __deskGuestCollections?: DeskCollections;
};

const GUEST_FALLBACK_REASON = "Safe fallback mode — sign in with GitHub as an allowlisted operator to use MongoDB Atlas";

/** Isolated in-memory store for guests; never shares state with the live Atlas desk. */
function guestCollections(): DeskCollections {
  return (globalForDesk.__deskGuestCollections ??= createMemoryCollections());
}

function state(): DeskDbState {
  if (!globalForDesk.__deskDbState) {
    globalForDesk.__deskDbState = {
      collections: null,
      initPromise: null,
      client: null,
      db: null,
      fallbackReason: null,
      fallbackFromConnectFailure: false,
      indexesEnsured: false,
    };
  }
  return globalForDesk.__deskDbState;
}

// ---------------------------------------------------------------------------
// Native MongoDB collection wrapper
// ---------------------------------------------------------------------------

function normalizeIdFilter(filter: Record<string, unknown> = {}): Filter<Document> {
  if (!("_id" in filter)) return filter as Filter<Document>;
  const id = filter._id;
  if (typeof id === "string" && ObjectId.isValid(id) && id.length === 24) {
    return { ...filter, _id: { $in: [id, new ObjectId(id)] } } as Filter<Document>;
  }
  return filter as Filter<Document>;
}

function fromMongo<T>(doc: Document): T {
  const { _id, ...rest } = doc;
  if (_id === undefined || _id === null) return rest as T;
  return { ...rest, _id: _id instanceof ObjectId ? _id.toHexString() : String(_id) } as T;
}

class MongoDeskCollection<T extends object> implements DeskCollection<T> {
  constructor(private readonly collection: Collection<Document>) {}

  async find(filter?: Record<string, unknown>, options?: FindOptions): Promise<T[]> {
    let cursor = this.collection.find(normalizeIdFilter(filter));
    if (options?.sort && Object.keys(options.sort).length > 0) cursor = cursor.sort(options.sort);
    if (options?.limit && options.limit > 0) cursor = cursor.limit(options.limit);
    const docs = await cursor.toArray();
    return docs.map((doc) => fromMongo<T>(doc));
  }

  async findOne(filter: Record<string, unknown>, options?: FindOptions): Promise<T | null> {
    const [doc] = await this.find(filter, { ...options, limit: 1 });
    return doc ?? null;
  }

  async insertOne(doc: T): Promise<{ insertedId: string }> {
    // Shallow copy: the driver mutates inserted documents by assigning `_id`,
    // and callers keep using the object they passed in.
    const toInsert: Record<string, unknown> = { ...(doc as Record<string, unknown>) };
    if (toInsert._id === undefined || toInsert._id === null) delete toInsert._id;
    const result = await this.collection.insertOne(toInsert);
    const id = result.insertedId;
    return { insertedId: id instanceof ObjectId ? id.toHexString() : String(id) };
  }

  async updateOne(
    filter: Record<string, unknown>,
    update: { $set?: Partial<T>; $push?: Record<string, unknown> },
    options?: { upsert?: boolean }
  ): Promise<{ matchedCount: number; modifiedCount: number }> {
    const mongoUpdate: Record<string, unknown> = {};
    if (update.$set) {
      const set: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(update.$set)) {
        if (key !== "_id" && value !== undefined) set[key] = value;
      }
      if (Object.keys(set).length > 0) mongoUpdate.$set = set;
    }
    if (update.$push && Object.keys(update.$push).length > 0) mongoUpdate.$push = update.$push;
    if (Object.keys(mongoUpdate).length === 0) {
      const matched = await this.collection.countDocuments(normalizeIdFilter(filter), { limit: 1 });
      return { matchedCount: matched, modifiedCount: 0 };
    }
    const result = await this.collection.updateOne(
      normalizeIdFilter(filter),
      mongoUpdate as UpdateFilter<Document>,
      { upsert: Boolean(options?.upsert) }
    );
    return {
      matchedCount: result.matchedCount,
      modifiedCount: result.modifiedCount + (result.upsertedCount ?? 0),
    };
  }

  async deleteMany(filter?: Record<string, unknown>): Promise<{ deletedCount: number }> {
    const result = await this.collection.deleteMany(normalizeIdFilter(filter));
    return { deletedCount: result.deletedCount };
  }

  async countDocuments(filter?: Record<string, unknown>): Promise<number> {
    return this.collection.countDocuments(normalizeIdFilter(filter));
  }
}

function wrapMongoDb(db: Db): DeskCollections {
  const col = <T extends object>(name: CollectionName) => new MongoDeskCollection<T>(db.collection(name));
  return {
    mode: "mongodb_live",
    data_drops: col<SanitizedDropDocument>(COLLECTION_NAMES.DATA_DROPS),
    signals: col<AlphaSignalDocument>(COLLECTION_NAMES.SIGNALS),
    board_channels: col<BoardChannelDocument>(COLLECTION_NAMES.BOARD_CHANNELS),
    board_messages: col<BoardMessageDocument>(COLLECTION_NAMES.BOARD_MESSAGES),
    trade_tickets: col<TradeTicketDocument>(COLLECTION_NAMES.TRADE_TICKETS),
    financial_events: col<FinancialEventDocument>(COLLECTION_NAMES.FINANCIAL_EVENTS),
  };
}

async function ensureIndexes(db: Db): Promise<void> {
  const s = state();
  if (s.indexesEnsured) return;
  await Promise.all(
    (Object.entries(COLLECTION_INDEX_SPECS) as Array<[CollectionName, (typeof COLLECTION_INDEX_SPECS)[CollectionName]]>).map(
      async ([name, specs]) => {
        if (specs.length === 0) return;
        try {
          await db.collection(name).createIndexes(
            specs.map((spec) => ({ key: spec.key, ...(spec.unique ? { unique: true } : {}) }))
          );
        } catch (error) {
          // An existing index with different options must not take the desk offline.
          console.warn(`[desk:db] index ensure failed for ${name}: ${errorMessage(error)}`);
        }
      }
    )
  );
  s.indexesEnsured = true;
}

async function ensureDefaultChannels(collections: DeskCollections): Promise<void> {
  // Idempotent per-slug seed: fills an empty collection and repairs a partial one.
  await Promise.all(
    DEFAULT_BOARD_CHANNELS.map(async (channel) => {
      const existing = await collections.board_channels.findOne({ slug: channel.slug });
      if (existing) return;
      try {
        await collections.board_channels.insertOne({ ...channel });
      } catch (error) {
        // A concurrent seeder won the unique { slug } race; that's fine.
        if ((error as { code?: number }).code !== 11000) throw error;
      }
    })
  );
}

// ---------------------------------------------------------------------------
// In-memory fallback
// ---------------------------------------------------------------------------

function uniqueKeysFor(name: CollectionName): string[][] {
  return COLLECTION_INDEX_SPECS[name].filter((spec) => spec.unique).map((spec) => Object.keys(spec.key));
}

function createMemoryCollections(): DeskCollections {
  const mem = <T extends object>(name: CollectionName, initial: T[] = []) =>
    new MemoryDeskCollection<T>(name, initial, uniqueKeysFor(name));
  return {
    mode: "memory_fallback",
    data_drops: mem<SanitizedDropDocument>(COLLECTION_NAMES.DATA_DROPS),
    signals: mem<AlphaSignalDocument>(COLLECTION_NAMES.SIGNALS),
    board_channels: mem<BoardChannelDocument>(
      COLLECTION_NAMES.BOARD_CHANNELS,
      DEFAULT_BOARD_CHANNELS.map((channel) => ({ ...channel }))
    ),
    board_messages: mem<BoardMessageDocument>(COLLECTION_NAMES.BOARD_MESSAGES),
    trade_tickets: mem<TradeTicketDocument>(COLLECTION_NAMES.TRADE_TICKETS),
    financial_events: mem<FinancialEventDocument>(COLLECTION_NAMES.FINANCIAL_EVENTS),
  };
}

function activateMemoryFallback(reason: string, fromConnectFailure: boolean): DeskCollections {
  const s = state();
  const collections = createMemoryCollections();
  s.collections = collections;
  s.fallbackReason = reason;
  s.fallbackFromConnectFailure = fromConnectFailure;
  console.warn(`[desk:db] MongoDB Atlas fallback active — ${reason}`);
  return collections;
}

// ---------------------------------------------------------------------------
// Connection lifecycle
// ---------------------------------------------------------------------------

async function connectLive(): Promise<DeskCollections> {
  const env = getEnv();
  const s = state();
  const timeoutMs = Math.min(env.adapterTimeoutMs, 5000);
  const started = Date.now();

  if (!s.client || !s.db) {
    const client = new MongoClient(env.mongodbUri, {
      serverSelectionTimeoutMS: timeoutMs,
      connectTimeoutMS: timeoutMs,
      maxPoolSize: 10,
      appName: "desk-control-plane",
      ignoreUndefined: true,
    });
    try {
      await client.connect();
      const db = client.db(env.mongodbDbName);
      await db.command({ ping: 1 });
      s.client = client;
      s.db = db;
    } catch (error) {
      await client.close().catch(() => undefined);
      throw error;
    }
  }

  const db = s.db as Db;
  await ensureIndexes(db);
  const collections = wrapMongoDb(db);
  await ensureDefaultChannels(collections);
  s.connectLatencyMs = Date.now() - started;
  s.connectedAt = new Date().toISOString();
  s.collections = collections;
  s.fallbackReason = null;
  s.fallbackFromConnectFailure = false;
  return collections;
}

async function initialize(): Promise<DeskCollections> {
  const env = getEnv();

  if (!env.hasMongoDb) {
    const reason = env.mongodbUri
      ? "MONGODB_URI is a placeholder (contains <user>/<password>/<cluster> or REPLACE_ME)"
      : "MONGODB_URI is not set";
    if (!env.demoFallbackEnabled) {
      throw new DatabaseUnavailableError(`${reason} and DEMO_FALLBACK_ENABLED=false`);
    }
    return activateMemoryFallback(reason, false);
  }

  try {
    return await connectLive();
  } catch (error) {
    const reason = `MongoDB Atlas unreachable (${errorMessage(error)})`;
    if (!env.demoFallbackEnabled) {
      throw new DatabaseUnavailableError(`${reason} and DEMO_FALLBACK_ENABLED=false`);
    }
    return activateMemoryFallback(reason, true);
  }
}

export async function getCollections(): Promise<DeskCollections> {
  if (isGuestAccess()) return guestCollections();
  const s = state();
  if (s.collections) return s.collections;
  if (!s.initPromise) {
    s.initPromise = initialize().finally(() => {
      s.initPromise = null;
    });
  }
  return s.initPromise;
}

/** Richer status used by /api/health. Never takes longer than `timeoutMs`. */
export async function getDbStatus(timeoutMs = 2500): Promise<DbStatus> {
  if (isGuestAccess()) {
    return {
      mode: "memory_fallback",
      healthy: true,
      detail: `${GUEST_FALLBACK_REASON} — using an isolated in-memory demo store`,
      fallbackReason: GUEST_FALLBACK_REASON,
      database: "in-memory",
    };
  }
  const env = getEnv();
  const started = Date.now();
  let collections: DeskCollections;
  try {
    collections = await withTimeout(getCollections(), timeoutMs, "MongoDB Atlas connection");
  } catch (error) {
    const pending = error instanceof Error && error.name === "TimeoutError";
    return {
      mode: env.hasMongoDb ? "mongodb_live" : "memory_fallback",
      healthy: false,
      detail: pending
        ? `MongoDB Atlas connection still pending after ${timeoutMs}ms (server selection in progress)${
            env.demoFallbackEnabled ? "; in-memory fallback engages if Atlas stays unreachable" : ""
          }`
        : errorMessage(error),
      latencyMs: Date.now() - started,
      database: env.mongodbDbName,
    };
  }

  const s = state();
  if (collections.mode === "memory_fallback") {
    return {
      mode: "memory_fallback",
      healthy: true,
      detail: `${s.fallbackReason ?? "In-memory store active"} — using in-memory demo store (data resets on restart)`,
      fallbackReason: s.fallbackReason ?? undefined,
      database: "in-memory",
    };
  }

  const pingStarted = Date.now();
  try {
    await withTimeout((s.db as Db).command({ ping: 1 }), timeoutMs, "MongoDB Atlas ping");
    const latencyMs = Date.now() - pingStarted;
    return {
      mode: "mongodb_live",
      healthy: true,
      detail: `Connected to MongoDB Atlas database "${env.mongodbDbName}" (ping ${latencyMs}ms)`,
      latencyMs,
      database: env.mongodbDbName,
    };
  } catch (error) {
    return {
      mode: "mongodb_live",
      healthy: false,
      detail: `MongoDB Atlas ping failed: ${errorMessage(error)}`,
      latencyMs: Date.now() - pingStarted,
      database: env.mongodbDbName,
    };
  }
}

export async function getDbMode(): Promise<{
  mode: StorageMode;
  detail: string;
  latencyMs?: number;
}> {
  const status = await getDbStatus();
  return { mode: status.mode, detail: status.detail, latencyMs: status.latencyMs };
}

export async function getStorageMode(): Promise<StorageMode> {
  return (await getCollections()).mode;
}

/**
 * Clears demo state (data_drops, signals, board_messages, trade_tickets, financial_events)
 * in whichever store is active and re-ensures DEFAULT_BOARD_CHANNELS.
 * Collections are cleared in place so references held by other modules stay valid.
 * If a previous live connection attempt failed, the reset retries Atlas first.
 */
export async function resetCollectionsForDemo(): Promise<void> {
  if (isGuestAccess()) {
    const guest = guestCollections();
    await Promise.all(DEMO_RESET_COLLECTIONS.map((name) => guest[name].deleteMany({})));
    await ensureDefaultChannels(guest);
    return;
  }
  const s = state();
  if (s.initPromise) await s.initPromise.catch(() => undefined);
  if (s.collections?.mode === "memory_fallback" && s.fallbackFromConnectFailure && getEnv().hasMongoDb) {
    s.collections = null;
  }

  const collections = await getCollections();
  await Promise.all(DEMO_RESET_COLLECTIONS.map((name) => collections[name].deleteMany({})));
  await ensureDefaultChannels(collections);
}

/** Closes the live client (tests / graceful shutdown). Next call to getCollections() re-initializes. */
export async function closeDbForTests(): Promise<void> {
  const s = state();
  if (s.client) await s.client.close().catch(() => undefined);
  globalForDesk.__deskDbState = undefined;
  globalForDesk.__deskGuestCollections = undefined;
}
