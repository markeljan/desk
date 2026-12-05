import {
  DEFAULT_BOARD_CHANNELS,
  type AlphaSignalDocument,
  type BoardChannelDocument,
  type BoardMessageDocument,
  type DeskCollection,
  type DeskCollections,
  type FinancialEventDocument,
  type FindOptions,
  type SanitizedDropDocument,
  type StorageMode,
  type TradeTicketDocument,
} from "@/lib/contracts";

function matchesFilter<T extends object>(doc: T, filter?: Record<string, unknown>): boolean {
  if (!filter || Object.keys(filter).length === 0) return true;
  const record = doc as Record<string, unknown>;
  return Object.entries(filter).every(([key, expected]) => {
    const actual = record[key];
    if (Array.isArray(actual) && !Array.isArray(expected)) {
      return actual.includes(expected);
    }
    return actual === expected;
  });
}

function applySort<T extends object>(docs: T[], sort?: Record<string, 1 | -1>): T[] {
  if (!sort || Object.keys(sort).length === 0) return docs;
  const entries = Object.entries(sort);
  return [...docs].sort((a, b) => {
    for (const [key, dir] of entries) {
      const av = (a as Record<string, unknown>)[key];
      const bv = (b as Record<string, unknown>)[key];
      if (av === bv) continue;
      if (av === undefined || av === null) return 1;
      if (bv === undefined || bv === null) return -1;
      if (av < bv) return -1 * dir;
      if (av > bv) return 1 * dir;
    }
    return 0;
  });
}

class StubMemoryCollection<T extends object> implements DeskCollection<T> {
  private items: T[];

  constructor(initial: T[] = []) {
    this.items = [...initial];
  }

  async find(filter?: Record<string, unknown>, options?: FindOptions): Promise<T[]> {
    let result = this.items.filter((doc) => matchesFilter(doc, filter));
    result = applySort(result, options?.sort);
    if (options?.limit && options.limit > 0) {
      result = result.slice(0, options.limit);
    }
    return result.map((item) => structuredClone(item));
  }

  async findOne(filter: Record<string, unknown>, options?: FindOptions): Promise<T | null> {
    const matches = await this.find(filter, { ...options, limit: 1 });
    return matches[0] ?? null;
  }

  async insertOne(doc: T): Promise<{ insertedId: string }> {
    const id = String((doc as Record<string, unknown>)._id ?? crypto.randomUUID());
    const stored = structuredClone({ ...doc, _id: id });
    this.items.push(stored);
    return { insertedId: id };
  }

  async updateOne(
    filter: Record<string, unknown>,
    update: { $set?: Partial<T>; $push?: Record<string, unknown> },
    options?: { upsert?: boolean }
  ): Promise<{ matchedCount: number; modifiedCount: number }> {
    const idx = this.items.findIndex((doc) => matchesFilter(doc, filter));
    if (idx === -1) {
      if (options?.upsert && update.$set) {
        await this.insertOne({ ...filter, ...update.$set } as T);
        return { matchedCount: 0, modifiedCount: 1 };
      }
      return { matchedCount: 0, modifiedCount: 0 };
    }
    const target = this.items[idx] as Record<string, unknown>;
    if (update.$set) {
      Object.assign(target, structuredClone(update.$set));
    }
    if (update.$push) {
      for (const [k, v] of Object.entries(update.$push)) {
        const arr = Array.isArray(target[k]) ? (target[k] as unknown[]) : [];
        arr.push(structuredClone(v));
        target[k] = arr;
      }
    }
    return { matchedCount: 1, modifiedCount: 1 };
  }

  async deleteMany(filter?: Record<string, unknown>): Promise<{ deletedCount: number }> {
    const before = this.items.length;
    this.items = this.items.filter((doc) => !matchesFilter(doc, filter));
    return { deletedCount: before - this.items.length };
  }

  async countDocuments(filter?: Record<string, unknown>): Promise<number> {
    return this.items.filter((doc) => matchesFilter(doc, filter)).length;
  }
}

const globalForStub = globalThis as unknown as {
  __deskStubCollections?: DeskCollections;
};

function createStubCollections(): DeskCollections {
  return {
    mode: "memory_fallback",
    data_drops: new StubMemoryCollection<SanitizedDropDocument>(),
    signals: new StubMemoryCollection<AlphaSignalDocument>(),
    board_channels: new StubMemoryCollection<BoardChannelDocument>(DEFAULT_BOARD_CHANNELS),
    board_messages: new StubMemoryCollection<BoardMessageDocument>(),
    trade_tickets: new StubMemoryCollection<TradeTicketDocument>(),
    financial_events: new StubMemoryCollection<FinancialEventDocument>(),
  };
}

/**
 * Phase 0 typed stub for getCollections().
 * Lane 2 replaces this module with full MongoDB Atlas + transparent memory fallback
 * while preserving the exact exported signatures.
 */
export async function getCollections(): Promise<DeskCollections> {
  if (!globalForStub.__deskStubCollections) {
    globalForStub.__deskStubCollections = createStubCollections();
  }
  return globalForStub.__deskStubCollections;
}

export async function getDbMode(): Promise<{
  mode: StorageMode;
  detail: string;
  latencyMs?: number;
}> {
  return {
    mode: "memory_fallback",
    detail: "Phase 0 in-memory stub (Lane 2 upgrades to MongoDB Atlas live + fallback)",
  };
}

export async function resetCollectionsForDemo(): Promise<void> {
  globalForStub.__deskStubCollections = createStubCollections();
}
