import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { errorMessage } from "@/lib/db/util";
import { isDeskHttpError } from "./errors";

/** Shared API-route helpers for Lane 2 routes (board, tickets, events, health). */

export const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

export function json<T>(body: T, status = 200): NextResponse<T> {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

export class InvalidJsonBodyError extends Error {
  readonly status = 400;
  readonly code = "INVALID_JSON";
  constructor() {
    super("Request body must be valid JSON");
    this.name = "InvalidJsonBodyError";
  }
}

export async function readJsonBody(request: Request): Promise<unknown> {
  const text = await request.text();
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new InvalidJsonBodyError();
  }
}

/** Maps typed desk errors to `{ error, code, details? }` with the right HTTP status. */
export function errorResponse(error: unknown): NextResponse {
  if (isDeskHttpError(error)) {
    const body: Record<string, unknown> = { error: error.message, code: error.code };
    if (error.details !== undefined) body.details = error.details;
    return NextResponse.json(body, { status: error.status, headers: NO_STORE_HEADERS });
  }
  if (error instanceof ZodError) {
    return NextResponse.json(
      { error: "Request validation failed", code: "VALIDATION_ERROR", details: error.issues },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  const candidate = error as { status?: unknown; code?: unknown } | null;
  if (candidate && typeof candidate.status === "number" && typeof candidate.code === "string") {
    return NextResponse.json(
      { error: errorMessage(error), code: candidate.code },
      { status: candidate.status, headers: NO_STORE_HEADERS }
    );
  }
  console.error("[desk:api] unhandled error", error);
  return NextResponse.json(
    { error: errorMessage(error), code: "INTERNAL_ERROR" },
    { status: 500, headers: NO_STORE_HEADERS }
  );
}
