import {
  ALLOWED_TRANSITIONS,
  type ActorIdentity,
  type FinancialEventDocument,
  type FinancialEventType,
} from "@/lib/contracts";
import { ForbiddenActorError, InvalidTransitionError } from "./errors";

export { ForbiddenActorError, InvalidTransitionError } from "./errors";

export function isHumanPm(actor: Pick<ActorIdentity, "kind" | "role"> | null | undefined): boolean {
  return actor?.kind === "human" && actor.role === "pm";
}

export function isTransitionAllowed(from: FinancialEventType, to: FinancialEventType): boolean {
  return (ALLOWED_TRANSITIONS[from] ?? []).includes(to);
}

/** Throws InvalidTransitionError (HTTP 409) unless `from -> to` is in ALLOWED_TRANSITIONS. */
export function assertTransitionAllowed(from: FinancialEventType, to: FinancialEventType): void {
  if (!isTransitionAllowed(from, to)) {
    throw new InvalidTransitionError(from, to, ALLOWED_TRANSITIONS[from] ?? []);
  }
}

export interface ActorAuthorizationContext {
  /** Current ledger state of the ticket (latest event type). */
  fromStatus?: FinancialEventType;
  /** Latest event on the chain; for EXECUTED it must be a human-PM APPROVED event. */
  latestEvent?: Pick<FinancialEventDocument, "eventId" | "eventType" | "actor">;
  ticketId?: string;
}

function logComplianceBlock(
  eventType: FinancialEventType,
  actor: ActorIdentity,
  reason: string,
  context?: ActorAuthorizationContext
): void {
  console.warn(
    `[desk:compliance] BLOCKED ${eventType} by ${actor.kind}:${actor.role} (${actor.actorId}) — ${reason}`,
    JSON.stringify({
      policy: "HUMAN_GATED_EXECUTION",
      attemptedEventType: eventType,
      actorId: actor.actorId,
      actorKind: actor.kind,
      actorRole: actor.role,
      coderWorkspaceId: actor.coderWorkspace?.workspaceId,
      ticketId: context?.ticketId,
      fromStatus: context?.fromStatus,
      at: new Date().toISOString(),
    })
  );
}

function forbid(
  eventType: FinancialEventType,
  actor: ActorIdentity,
  reason: string,
  context?: ActorAuthorizationContext
): never {
  logComplianceBlock(eventType, actor, reason, context);
  throw new ForbiddenActorError(
    `FORBIDDEN_ACTOR: ${actor.displayName} (${actor.kind}:${actor.role}) may not emit ${eventType}. ${reason}`,
    actor,
    eventType
  );
}

/**
 * HARD SECURITY GUARDRAIL — who may emit which Financial Event.
 *
 *  - coder_agent may NEVER emit APPROVED, EXECUTED or EXECUTION_FAILED (403 FORBIDDEN_ACTOR + compliance log).
 *  - APPROVED: only kind "human" with role "pm".
 *  - REJECTED of a DELIBERATED ticket (the final PM decision): only human PM.
 *    (An agent such as the Risk Officer may still reject a PROPOSED ticket.)
 *  - EXECUTED / EXECUTION_FAILED: only kind "system" (the control-plane execution runner),
 *    and only directly on top of an APPROVED event emitted by a verified human PM.
 *  - PROPOSED / DELIBERATED: any authenticated actor kind.
 *
 * Can be called without context (static check) and again with context once the ticket is loaded.
 */
export function assertActorAuthorizedForTransition(
  eventType: FinancialEventType,
  actor: ActorIdentity,
  context?: ActorAuthorizationContext
): void {
  if (!actor || typeof actor !== "object" || !actor.kind || !actor.role) {
    throw new ForbiddenActorError(
      `FORBIDDEN_ACTOR: an identified actor is required to emit ${eventType}`,
      (actor ?? { actorId: "unknown", displayName: "Unknown", kind: "coder_agent", role: "analyst" }) as ActorIdentity,
      eventType
    );
  }

  switch (eventType) {
    case "APPROVED": {
      if (actor.kind === "coder_agent") {
        forbid(eventType, actor, "Coder-isolated agents can propose and deliberate but never approve trades.", context);
      }
      if (!isHumanPm(actor)) {
        forbid(eventType, actor, "Only a human Portfolio Manager (kind=human, role=pm) may approve.", context);
      }
      return;
    }

    case "EXECUTED":
    case "EXECUTION_FAILED": {
      if (actor.kind === "coder_agent") {
        forbid(
          eventType,
          actor,
          "Coder-isolated agents have no brokerage access; only the control-plane execution runner may record executions.",
          context
        );
      }
      if (actor.kind !== "system") {
        forbid(
          eventType,
          actor,
          "Executions are recorded only by the control-plane execution runner (kind=system) after human approval.",
          context
        );
      }
      const latest = context?.latestEvent;
      if (latest && latest.eventType === "APPROVED" && !isHumanPm(latest.actor)) {
        forbid(
          eventType,
          actor,
          `Approval ${latest.eventId} was not emitted by a verified human PM; execution refused.`,
          context
        );
      }
      return;
    }

    case "REJECTED": {
      if (context?.fromStatus === "DELIBERATED" && !isHumanPm(actor)) {
        forbid(
          eventType,
          actor,
          "Final rejection of a DELIBERATED ticket is a human Portfolio Manager decision.",
          context
        );
      }
      return;
    }

    case "PROPOSED":
    case "DELIBERATED":
    default:
      return;
  }
}
