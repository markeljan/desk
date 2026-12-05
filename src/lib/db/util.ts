/**
 * Small shared server-side utilities for Lane 2 (db / board / ledger / brokerage).
 */

const globalClock = globalThis as unknown as { __deskMonotonicClockMs?: number };

/**
 * Monotonic ISO-8601 timestamp. Guarantees strictly increasing values within a
 * process (shared across Next.js route bundles via globalThis), so documents
 * created within the same millisecond still sort chronologically on `createdAt`.
 */
export function nowIso(): string {
  const wall = Date.now();
  const last = globalClock.__deskMonotonicClockMs ?? 0;
  const next = wall > last ? wall : last + 1;
  globalClock.__deskMonotonicClockMs = next;
  return new Date(next).toISOString();
}

export function addMinutesIso(iso: string, minutes: number): string {
  return new Date(new Date(iso).getTime() + minutes * 60_000).toISOString();
}

export class TimeoutError extends Error {
  constructor(label: string, ms: number) {
    super(`${label} timed out after ${ms}ms`);
    this.name = "TimeoutError";
  }
}

/** Races a promise against a timer. The underlying work is not cancelled. */
export async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new TimeoutError(label, ms)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Deep-copies JSON-compatible data, dropping `undefined` keys exactly the way
 * JSON.stringify does. Used so that what we hash is byte-for-byte what we store.
 */
export function toPlainData<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Shallow copy with `undefined` values removed (safe for `$set`). */
export function stripUndefined<T extends object>(value: T): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value)) {
    if (v !== undefined) out[key] = v;
  }
  return out as Partial<T>;
}

/** Removes credentials from connection strings / URLs before they reach logs or the UI. */
export function redactSecrets(message: string): string {
  return message
    .replace(/(mongodb(?:\+srv)?:\/\/)[^@\s/]+@/gi, "$1***:***@")
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]+/g, "$1***")
    .replace(/sk-ant-[A-Za-z0-9_-]+/g, "sk-ant-***");
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return redactSecrets(error.message);
  return redactSecrets(String(error));
}
