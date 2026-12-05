import type { DeskCollection, FindOptions } from "@/lib/contracts";

/**
 * In-memory DeskCollection used for the transparent demo fallback.
 *
 * Supports the MongoDB query subset the desk actually uses:
 *  - equality on top-level or dotted paths (array fields match on membership)
 *  - operators: $in, $nin, $ne, $exists, $gt, $gte, $lt, $lte, plus top-level $or / $and
 *  - sort on (dotted) paths, limit
 *  - updateOne with $set (dotted paths allowed), $push (incl. { $each }), upsert
 *  - unique index emulation (throws a Mongo-compatible duplicate key error, code 11000)
 */

export class DuplicateKeyError extends Error {
  readonly code = 11000;
  constructor(collection: string, key: Record<string, unknown>) {
    super(`E11000 duplicate key error collection: ${collection} dup key: ${JSON.stringify(key)}`);
    this.name = "DuplicateKeyError";
  }
}

const OPERATOR_KEYS = new Set(["$in", "$nin", "$ne", "$exists", "$gt", "$gte", "$lt", "$lte"]);

function getPath(doc: unknown, path: string): unknown {
  let current: unknown = doc;
  for (const segment of path.split(".")) {
    if (current === null || current === undefined || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

function setPath(doc: Record<string, unknown>, path: string, value: unknown): void {
  const segments = path.split(".");
  let current: Record<string, unknown> = doc;
  for (let i = 0; i < segments.length - 1; i += 1) {
    const segment = segments[i];
    const next = current[segment];
    if (next === null || next === undefined || typeof next !== "object") {
      current[segment] = {};
    }
    current = current[segment] as Record<string, unknown>;
  }
  current[segments[segments.length - 1]] = value;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}

function isOperatorObject(value: unknown): value is Record<string, unknown> {
  if (!isPlainObject(value)) return false;
  const keys = Object.keys(value);
  return keys.length > 0 && keys.every((k) => OPERATOR_KEYS.has(k));
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== "object") return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

function valueMatches(actual: unknown, expected: unknown): boolean {
  if (Array.isArray(actual) && !Array.isArray(expected)) {
    return actual.some((item) => deepEqual(item, expected));
  }
  if (expected === null) return actual === null || actual === undefined;
  return deepEqual(actual, expected);
}

function compare(a: unknown, b: unknown): number | null {
  if (a === undefined || a === null || b === undefined || b === null) return null;
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (typeof a === "string" && typeof b === "string") return a < b ? -1 : a > b ? 1 : 0;
  return null;
}

function operatorMatches(actual: unknown, ops: Record<string, unknown>): boolean {
  return Object.entries(ops).every(([op, operand]) => {
    switch (op) {
      case "$in":
        return Array.isArray(operand) && operand.some((candidate) => valueMatches(actual, candidate));
      case "$nin":
        return Array.isArray(operand) && !operand.some((candidate) => valueMatches(actual, candidate));
      case "$ne":
        return !valueMatches(actual, operand);
      case "$exists":
        return Boolean(operand) === (actual !== undefined);
      case "$gt": {
        const c = compare(actual, operand);
        return c !== null && c > 0;
      }
      case "$gte": {
        const c = compare(actual, operand);
        return c !== null && c >= 0;
      }
      case "$lt": {
        const c = compare(actual, operand);
        return c !== null && c < 0;
      }
      case "$lte": {
        const c = compare(actual, operand);
        return c !== null && c <= 0;
      }
      default:
        return false;
    }
  });
}

export function matchesFilter(doc: object, filter?: Record<string, unknown>): boolean {
  if (!filter) return true;
  return Object.entries(filter).every(([key, expected]) => {
    if (key === "$or") {
      return Array.isArray(expected) && expected.some((sub) => matchesFilter(doc, sub as Record<string, unknown>));
    }
    if (key === "$and") {
      return Array.isArray(expected) && expected.every((sub) => matchesFilter(doc, sub as Record<string, unknown>));
    }
    const actual = getPath(doc, key);
    if (isOperatorObject(expected)) return operatorMatches(actual, expected);
    return valueMatches(actual, expected);
  });
}

export function applySort<T extends object>(docs: T[], sort?: Record<string, 1 | -1>): T[] {
  if (!sort || Object.keys(sort).length === 0) return docs;
  const entries = Object.entries(sort);
  // Array.prototype.sort is stable, so ties keep insertion order (like natural order in Mongo).
  return [...docs].sort((a, b) => {
    for (const [key, dir] of entries) {
      const av = getPath(a, key);
      const bv = getPath(b, key);
      if (av === bv) continue;
      if (av === undefined || av === null) return -1 * dir;
      if (bv === undefined || bv === null) return 1 * dir;
      if ((av as number | string) < (bv as number | string)) return -1 * dir;
      if ((av as number | string) > (bv as number | string)) return 1 * dir;
    }
    return 0;
  });
}

function equalityFields(filter: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(filter)) {
    if (key.startsWith("$") || isOperatorObject(value)) continue;
    setPath(out, key, value);
  }
  return out;
}

export class MemoryDeskCollection<T extends object> implements DeskCollection<T> {
  private items: T[] = [];

  constructor(
    private readonly collectionName: string,
    initial: T[] = [],
    private readonly uniqueKeys: string[][] = []
  ) {
    for (const doc of initial) {
      this.insertSync(doc);
    }
  }

  private assertUnique(candidate: object, ignoreIndex = -1): void {
    for (const keyFields of this.uniqueKeys) {
      const keyValues: Record<string, unknown> = {};
      for (const field of keyFields) keyValues[field] = getPath(candidate, field);
      const clash = this.items.some(
        (existing, idx) =>
          idx !== ignoreIndex && keyFields.every((field) => deepEqual(getPath(existing, field), keyValues[field]))
      );
      if (clash) throw new DuplicateKeyError(this.collectionName, keyValues);
    }
    const id = (candidate as Record<string, unknown>)._id;
    if (id !== undefined && this.items.some((existing, idx) => idx !== ignoreIndex && (existing as Record<string, unknown>)._id === id)) {
      throw new DuplicateKeyError(this.collectionName, { _id: id });
    }
  }

  private insertSync(doc: T): string {
    const rawId = (doc as Record<string, unknown>)._id;
    const id = rawId === undefined || rawId === null ? crypto.randomUUID() : String(rawId);
    const stored = structuredClone({ ...doc, _id: id }) as T;
    this.assertUnique(stored);
    this.items.push(stored);
    return id;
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
    return { insertedId: this.insertSync(doc) };
  }

  async updateOne(
    filter: Record<string, unknown>,
    update: { $set?: Partial<T>; $push?: Record<string, unknown> },
    options?: { upsert?: boolean }
  ): Promise<{ matchedCount: number; modifiedCount: number }> {
    const idx = this.items.findIndex((doc) => matchesFilter(doc, filter));
    if (idx === -1) {
      if (!options?.upsert) return { matchedCount: 0, modifiedCount: 0 };
      const base = equalityFields(filter) as Record<string, unknown>;
      this.applyUpdate(base, update);
      this.insertSync(base as T);
      return { matchedCount: 0, modifiedCount: 1 };
    }
    const draft = structuredClone(this.items[idx]) as Record<string, unknown>;
    this.applyUpdate(draft, update);
    this.assertUnique(draft, idx);
    this.items[idx] = draft as T;
    return { matchedCount: 1, modifiedCount: 1 };
  }

  private applyUpdate(
    target: Record<string, unknown>,
    update: { $set?: Partial<T>; $push?: Record<string, unknown> }
  ): void {
    if (update.$set) {
      for (const [path, value] of Object.entries(update.$set)) {
        if (path === "_id" || value === undefined) continue;
        setPath(target, path, structuredClone(value));
      }
    }
    if (update.$push) {
      for (const [path, value] of Object.entries(update.$push)) {
        const existing = getPath(target, path);
        const arr = Array.isArray(existing) ? [...existing] : [];
        if (isPlainObject(value) && Array.isArray(value.$each)) {
          arr.push(...value.$each.map((v) => structuredClone(v)));
        } else {
          arr.push(structuredClone(value));
        }
        setPath(target, path, arr);
      }
    }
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
