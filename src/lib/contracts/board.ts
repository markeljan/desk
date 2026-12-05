import { z } from "zod";

export type ActorKind = "human" | "coder_agent" | "system";
export type ActorRole = "pm" | "analyst" | "risk_officer" | "execution_desk" | "data_ingestor";
export type BoardChannelSlug = "desk-equities" | "risk-compliance" | "executions";

export interface CoderWorkspaceProof {
  workspaceId: string;
  templateName: string;
  verifiedVia: "coder_mcp" | "coder_api" | "simulated_boundary";
  secretsIsolated: true;
}

export interface ActorIdentity {
  actorId: string;
  displayName: string;
  kind: ActorKind;
  role: ActorRole;
  coderWorkspace?: CoderWorkspaceProof;
}

export interface TaskClaim {
  status: "open" | "claimed" | "completed" | "failed";
  claimedBy?: ActorIdentity;
  claimedAt?: string;
  leaseExpiresAt?: string;
}

export type BoardCitationType =
  | "cognee_memory"
  | "data_drop"
  | "signal"
  | "you_web"
  | "policy_rule";

export interface BoardCitation {
  type: BoardCitationType;
  refId: string;
  label: string;
  excerpt: string;
  url?: string;
}

export interface BoardChannelDocument {
  _id?: string;
  slug: BoardChannelSlug;
  name: string;
  description: string;
  createdAt: string;
}

export interface BoardMessageDocument {
  _id?: string;
  messageId: string;
  channelSlug: BoardChannelSlug;
  parentId: string | null;
  author: ActorIdentity;
  body: string;
  citations: BoardCitation[];
  attachedSignalId?: string;
  attachedTicketId?: string;
  claim?: TaskClaim;
  createdAt: string;
}

export const ActorKindSchema = z.enum(["human", "coder_agent", "system"]);
export const ActorRoleSchema = z.enum([
  "pm",
  "analyst",
  "risk_officer",
  "execution_desk",
  "data_ingestor",
]);
export const BoardChannelSlugSchema = z.enum([
  "desk-equities",
  "risk-compliance",
  "executions",
]);

export const CoderWorkspaceProofSchema = z.object({
  workspaceId: z.string().min(1),
  templateName: z.string().min(1),
  verifiedVia: z.enum(["coder_mcp", "coder_api", "simulated_boundary"]),
  secretsIsolated: z.literal(true),
});

export const ActorIdentitySchema = z.object({
  actorId: z.string().min(1),
  displayName: z.string().min(1),
  kind: ActorKindSchema,
  role: ActorRoleSchema,
  coderWorkspace: CoderWorkspaceProofSchema.optional(),
});

export const TaskClaimSchema = z.object({
  status: z.enum(["open", "claimed", "completed", "failed"]),
  claimedBy: ActorIdentitySchema.optional(),
  claimedAt: z.string().optional(),
  leaseExpiresAt: z.string().optional(),
});

export const BoardCitationSchema = z.object({
  type: z.enum(["cognee_memory", "data_drop", "signal", "you_web", "policy_rule"]),
  refId: z.string().min(1),
  label: z.string().min(1),
  excerpt: z.string(),
  url: z.string().url().optional(),
});

export const DEFAULT_HUMAN_PM: ActorIdentity = {
  actorId: "human:markel",
  displayName: "Markel (Portfolio Manager)",
  kind: "human",
  role: "pm",
};

export const EQUITY_ANALYST_ACTOR: ActorIdentity = {
  actorId: "agent:analyst-equities",
  displayName: "Equity Analyst Agent",
  kind: "coder_agent",
  role: "analyst",
  coderWorkspace: {
    workspaceId: "desk-analyst-sandbox",
    templateName: "desk-analyst-sandbox",
    verifiedVia: "coder_mcp",
    secretsIsolated: true,
  },
};

export const RISK_OFFICER_ACTOR: ActorIdentity = {
  actorId: "agent:risk-officer",
  displayName: "Risk & Compliance Agent",
  kind: "coder_agent",
  role: "risk_officer",
  coderWorkspace: {
    workspaceId: "desk-risk-sandbox",
    templateName: "desk-analyst-sandbox",
    verifiedVia: "coder_mcp",
    secretsIsolated: true,
  },
};

export const SYSTEM_ACTOR: ActorIdentity = {
  actorId: "system:desk-control-plane",
  displayName: "Desk Control Plane",
  kind: "system",
  role: "execution_desk",
};

export const DEFAULT_BOARD_CHANNELS: BoardChannelDocument[] = [
  {
    slug: "desk-equities",
    name: "#desk-equities",
    description: "Live equity catalysts, Cognee graph recall, and analyst trade proposals",
    createdAt: "2026-12-05T13:00:00.000Z",
  },
  {
    slug: "risk-compliance",
    name: "#risk-compliance",
    description: "Mandate Policy §3.1-§3.4 checks, drawdown audits, and sizing governance",
    createdAt: "2026-12-05T13:00:00.000Z",
  },
  {
    slug: "executions",
    name: "#executions",
    description: "Human-approved executions, fill receipts, and immutable Financial Event log",
    createdAt: "2026-12-05T13:00:00.000Z",
  },
];
