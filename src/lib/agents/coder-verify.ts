import { timingSafeEqual } from "node:crypto";
import {
  EQUITY_ANALYST_ACTOR,
  RISK_OFFICER_ACTOR,
  type ActorIdentity,
  type CoderWorkspaceProof,
} from "@/lib/contracts";
import { getEnv } from "@/lib/env";

const TEMPLATE = "desk-analyst-sandbox";

export function authenticatedWorkspace(headers: Headers): string | undefined {
  const { deskMcpSharedSecret, coderWorkspaceName } = getEnv();
  const secret = headers.get("X-Desk-MCP-Secret");
  const workspace = headers.get("Coder-Workspace");
  // The public Phase 0 demo default is not an authentication credential.
  if (!secret || deskMcpSharedSecret === "dev-desk-mcp-secret" || workspace !== coderWorkspaceName) {
    return undefined;
  }
  const provided = Buffer.from(secret);
  const expected = Buffer.from(deskMcpSharedSecret);
  return provided.length === expected.length && timingSafeEqual(provided, expected)
    ? workspace
    : undefined;
}

export function withWorkspace(actor: ActorIdentity, proof: CoderWorkspaceProof): ActorIdentity {
  return { ...actor, coderWorkspace: proof };
}

export function mcpWorkspaceProof(workspaceId: string): CoderWorkspaceProof {
  return { workspaceId, templateName: TEMPLATE, verifiedVia: "coder_mcp", secretsIsolated: true };
}

export async function verifyCoderActors(forceFallback = false, mcpWorkspace?: string) {
  const env = getEnv();
  let proof: CoderWorkspaceProof = {
    workspaceId: env.coderWorkspaceName,
    templateName: TEMPLATE,
    verifiedVia: "simulated_boundary",
    secretsIsolated: true,
  };
  if (mcpWorkspace) {
    proof = mcpWorkspaceProof(mcpWorkspace);
  } else if (!forceFallback && env.hasCoder) {
    try {
      const url = new URL(`${env.coderUrl}/api/v2/workspaces`);
      url.searchParams.set("q", `owner:me name:${env.coderWorkspaceName}`);
      const response = await fetch(url, {
        headers: { "Coder-Session-Token": env.coderSessionToken },
        signal: AbortSignal.timeout(env.adapterTimeoutMs),
        redirect: "error",
        cache: "no-store",
      });
      if (response.ok) {
        const { workspaces } = (await response.json()) as {
          workspaces?: Array<{
            name: string;
            id: string;
            template_name?: string;
            latest_build?: { status?: string };
          }>;
        };
        const workspace = workspaces?.find((item) =>
          item.name === env.coderWorkspaceName &&
          typeof item.id === "string" && item.id.length > 0 &&
          (!item.latest_build?.status || item.latest_build.status === "running"),
        );
        if (workspace) {
          proof = {
            ...proof,
            workspaceId: workspace.id,
            templateName: workspace.template_name || TEMPLATE,
            verifiedVia: "coder_api",
          };
        }
      }
    } catch {
      // An unreachable Coder instance is not workspace verification.
    }
  }
  return {
    analyst: withWorkspace(EQUITY_ANALYST_ACTOR, proof),
    riskOfficer: withWorkspace(RISK_OFFICER_ACTOR, proof),
    mode: proof.verifiedVia,
  };
}
