import type { ActorIdentity, AutonomyEvaluation, AutonomyMandate, OrderSpec, PolicyCheck } from "@/lib/contracts";
import { isGuestAccess } from "@/lib/auth/access";
import { getEnv } from "@/lib/env";

export const AUTONOMOUS_PM_MANDATE_ACTOR: ActorIdentity = {
  actorId: "human:markel:autonomy-mandate",
  displayName: "Autonomous Safe-Limit Mandate (Pre-Auth · Markel PM)",
  kind: "human",
  role: "pm",
};

type MandatePatch = Partial<Pick<AutonomyMandate, "enabled" | "maxAutoNotionalUsd" | "minConfidence" | "maxStopLossPct">>;
const globalState = globalThis as typeof globalThis & {
  __deskAutonomyMandate?: AutonomyMandate;
  __deskGuestAutonomyMandate?: AutonomyMandate;
};
/** Guests edit their own mandate copy so they can never loosen the live desk's limits. */
const state = {
  get __deskAutonomyMandate(): AutonomyMandate | undefined {
    return isGuestAccess() ? globalState.__deskGuestAutonomyMandate : globalState.__deskAutonomyMandate;
  },
  set __deskAutonomyMandate(value: AutonomyMandate | undefined) {
    if (isGuestAccess()) globalState.__deskGuestAutonomyMandate = value;
    else globalState.__deskAutonomyMandate = value;
  },
};

export function resetAutonomyMandate(): AutonomyMandate {
  state.__deskAutonomyMandate = {
    enabled: true,
    maxAutoNotionalUsd: 100_000,
    minConfidence: 0.8,
    maxStopLossPct: 3.5,
    allowedOrderTypes: ["LIMIT"],
    requireRiskClear: true,
    preAuthorizedBy: "Markel (Portfolio Manager)",
    updatedAt: new Date().toISOString(),
  };
  return getAutonomyMandate();
}

export function getAutonomyMandate(): AutonomyMandate {
  const mandate = state.__deskAutonomyMandate;
  return mandate ? { ...mandate, allowedOrderTypes: [...mandate.allowedOrderTypes] } : resetAutonomyMandate();
}

export function updateAutonomyMandate(patch: MandatePatch): AutonomyMandate {
  state.__deskAutonomyMandate = { ...getAutonomyMandate(), ...patch, updatedAt: new Date().toISOString() };
  return getAutonomyMandate();
}

export function evaluateAutonomy({
  orderSpec, confidence, policyChecks, mandate = getAutonomyMandate(), brokerageAdapter = getEnv().brokerageAdapter,
}: {
  orderSpec: OrderSpec;
  confidence: number;
  policyChecks: PolicyCheck[];
  mandate?: AutonomyMandate;
  brokerageAdapter?: string;
}): AutonomyEvaluation {
  const { limitPrice, stopLossPrice, side, notionalEstimateUsd, quantity, orderType } = orderSpec;
  const stopDistance = limitPrice && stopLossPrice && limitPrice > 0 && stopLossPrice > 0
    ? (side === "BUY" ? limitPrice - stopLossPrice : stopLossPrice - limitPrice) / limitPrice * 100
    : NaN;
  const actualNotional = Math.round(quantity * (limitPrice ?? NaN) * 100) / 100;
  const notional = Math.max(actualNotional, notionalEstimateUsd);
  const failures = policyChecks.filter((check) => check.passed !== true);
  const paper = brokerageAdapter === "paper_deterministic";
  const checks: PolicyCheck[] = [
    { ruleId: "AUTONOMY-ENABLED", passed: mandate.enabled === true, detail: mandate.enabled ? "Mandate enabled." : "Autonomous mandate is disabled." },
    {
      ruleId: "AUTONOMY-NOTIONAL-CAP", passed: Number.isFinite(notional) && notional > 0 && notional <= mandate.maxAutoNotionalUsd,
      detail: "$" + notional.toLocaleString("en-US") + " notional against a $" + mandate.maxAutoNotionalUsd.toLocaleString("en-US") + " safe cap.",
    },
    {
      ruleId: "AUTONOMY-MIN-CONVICTION", passed: confidence >= mandate.minConfidence && confidence <= 1,
      detail: (confidence * 100).toFixed(0) + "% conviction against a " + (mandate.minConfidence * 100).toFixed(0) + "% minimum.",
    },
    {
      ruleId: "AUTONOMY-ORDER-TYPE", passed: mandate.allowedOrderTypes.includes(orderType),
      detail: orderType + " order against allowed types " + mandate.allowedOrderTypes.join(", ") + ".",
    },
    {
      ruleId: "AUTONOMY-STOP-LOSS", passed: stopDistance > 0 && stopDistance <= mandate.maxStopLossPct + 0.05,
      detail: Number.isFinite(stopDistance) ? stopDistance.toFixed(2) + "% stop against a " + mandate.maxStopLossPct + "% mandate."
        : "A protective stop and a valid limit price are required.",
    },
    {
      ruleId: "AUTONOMY-RISK-CLEAR",
      passed: paper && (!mandate.requireRiskClear || (policyChecks.length > 0 && failures.length === 0)),
      detail: !paper ? "Live brokerage requires an explicit human PM approval."
        : failures.length ? "Risk review flagged " + failures.map((check) => check.ruleId).join(", ") + "."
        : policyChecks.length ? "Risk review cleared." : "Risk review is missing.",
    },
  ];
  const blocked = checks.filter((check) => !check.passed);
  const eligible = blocked.length === 0;
  return {
    eligible,
    decision: eligible ? "autonomous_executed" : "escalated_to_human",
    reason: eligible ? "Paper order cleared all six pre-authorized safe limits. " + checks[1].detail
      : blocked.map((check) => check.detail).join(" "),
    checks,
    mandate,
  };
}
