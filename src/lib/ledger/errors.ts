import type { ActorIdentity, FinancialEventType } from "@/lib/contracts";

/** Base class for errors that map to a specific HTTP status in API routes. */
export class DeskHttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(message: string, status: number, code: string, details?: unknown) {
    super(message);
    this.name = new.target.name;
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function isDeskHttpError(error: unknown): error is DeskHttpError {
  if (error instanceof DeskHttpError) return true;
  const candidate = error as { status?: unknown; code?: unknown; message?: unknown } | null;
  return (
    candidate !== null &&
    typeof candidate === "object" &&
    typeof candidate.status === "number" &&
    typeof candidate.code === "string" &&
    typeof candidate.message === "string"
  );
}

/** 403 — actor is not permitted to emit this Financial Event (e.g. coder_agent -> APPROVED). */
export class ForbiddenActorError extends DeskHttpError {
  readonly actor: ActorIdentity;
  readonly attemptedEventType: FinancialEventType;

  constructor(message: string, actor: ActorIdentity, attemptedEventType: FinancialEventType) {
    super(message, 403, "FORBIDDEN_ACTOR", {
      actorId: actor.actorId,
      actorKind: actor.kind,
      actorRole: actor.role,
      attemptedEventType,
    });
    this.actor = actor;
    this.attemptedEventType = attemptedEventType;
  }
}

/** 409 — the requested state transition is not in ALLOWED_TRANSITIONS. */
export class InvalidTransitionError extends DeskHttpError {
  readonly from: FinancialEventType;
  readonly to: FinancialEventType;

  constructor(from: FinancialEventType, to: FinancialEventType, allowed: FinancialEventType[]) {
    super(
      `Illegal Financial Event transition ${from} -> ${to}. Allowed from ${from}: ${
        allowed.length > 0 ? allowed.join(", ") : "none (terminal state)"
      }`,
      409,
      "INVALID_TRANSITION",
      { from, to, allowed }
    );
    this.from = from;
    this.to = to;
  }
}

/** 404 — no trade ticket with this id. */
export class TicketNotFoundError extends DeskHttpError {
  constructor(ticketId: string) {
    super(`Trade ticket ${ticketId} not found`, 404, "TICKET_NOT_FOUND", { ticketId });
  }
}

/** 400 — request payload failed validation. */
export class LedgerValidationError extends DeskHttpError {
  constructor(message: string, details?: unknown) {
    super(message, 400, "VALIDATION_ERROR", details);
  }
}

/** 409 — another transition was appended concurrently (unique { ticketId, sequence } index). */
export class ConcurrentTransitionError extends DeskHttpError {
  constructor(ticketId: string, sequence: number) {
    super(
      `Concurrent transition detected on ${ticketId}: sequence ${sequence} already exists. Reload and retry.`,
      409,
      "CONCURRENT_TRANSITION",
      { ticketId, sequence }
    );
  }
}

/** 409 — refusing to append onto a hash chain that fails verification. */
export class LedgerIntegrityError extends DeskHttpError {
  constructor(ticketId: string, detail: string, brokenEventIds: string[]) {
    super(
      `Refusing to append to ${ticketId}: hash chain integrity check failed (${detail})`,
      409,
      "LEDGER_INTEGRITY_VIOLATION",
      { ticketId, brokenEventIds }
    );
  }
}
