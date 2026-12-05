import type { SponsorHealthEntry } from "@/lib/contracts";
import { getBrokerageAdapter } from "@/lib/brokerage";
import { getDbStatus } from "@/lib/db/mongo";
import { errorMessage, withTimeout } from "@/lib/db/util";
import type { DeskEnv } from "@/lib/env";

/** Per-probe budget. All probes run in parallel so /api/health answers in < 3s. */
export const PROBE_TIMEOUT_MS = 2200;

async function timedFetch(url: string, init: RequestInit, timeoutMs: number) {
  const started = Date.now();
  const response = await fetch(url, {
    ...init,
    cache: "no-store",
    redirect: "follow",
    signal: AbortSignal.timeout(timeoutMs),
  });
  return { response, latencyMs: Date.now() - started };
}

function describeFetchError(error: unknown): string {
  const err = error as { name?: string; cause?: { code?: string; message?: string } };
  if (err?.name === "TimeoutError" || err?.name === "AbortError") return `timed out after ${PROBE_TIMEOUT_MS}ms`;
  if (err?.cause?.code) return err.cause.code;
  return errorMessage(error);
}

export async function probeMongo(): Promise<SponsorHealthEntry> {
  const status = await getDbStatus(PROBE_TIMEOUT_MS);
  return {
    name: "MongoDB Atlas",
    state: status.mode === "memory_fallback" ? "fallback" : status.healthy ? "live" : "error",
    detail: status.detail,
    latencyMs: status.latencyMs,
  };
}

export async function probeCognee(env: DeskEnv): Promise<SponsorHealthEntry> {
  const name = "Cognee Graph Memory";
  const fallbackState = env.demoFallbackEnabled ? "fallback" : "error";
  if (!env.hasCognee) {
    return {
      name,
      state: env.demoFallbackEnabled ? "fallback" : "disabled",
      detail: "COGNEE_API_KEY not configured for remote Cognee — local graph fallback",
    };
  }
  const headers: Record<string, string> = { Accept: "application/json" };
  if (env.cogneeApiKey) headers["X-Api-Key"] = env.cogneeApiKey;
  if (env.cogneeTenantId) headers["X-Tenant-Id"] = env.cogneeTenantId;
  try {
    const { response, latencyMs } = await timedFetch(`${env.cogneeApiUrl}/health`, { headers }, PROBE_TIMEOUT_MS);
    if (response.ok) {
      return { name, state: "live", detail: `Cognee API healthy at ${env.cogneeApiUrl}`, latencyMs };
    }
    if (response.status === 401 || response.status === 403) {
      return { name, state: "error", detail: `Cognee rejected credentials (HTTP ${response.status})`, latencyMs };
    }
    return {
      name,
      state: fallbackState,
      detail: `Cognee /health returned HTTP ${response.status}${env.demoFallbackEnabled ? " — local graph fallback active" : ""}`,
      latencyMs,
    };
  } catch (error) {
    return {
      name,
      state: fallbackState,
      detail: `Cognee unreachable at ${env.cogneeApiUrl} (${describeFetchError(error)})${
        env.demoFallbackEnabled ? " — local graph fallback active" : ""
      }`,
    };
  }
}

export async function probeCoder(env: DeskEnv): Promise<SponsorHealthEntry> {
  const name = "Coder Boundary";
  const unreachableState = env.demoFallbackEnabled ? "simulated" : "error";
  try {
    if (env.coderSessionToken) {
      const { response, latencyMs } = await timedFetch(
        `${env.coderUrl}/api/v2/users/me`,
        { headers: { Accept: "application/json", "Coder-Session-Token": env.coderSessionToken } },
        PROBE_TIMEOUT_MS
      );
      if (response.ok) {
        const me = (await response.json().catch(() => ({}))) as { username?: string };
        return {
          name,
          state: "live",
          detail: `Coder control plane authenticated as ${me.username ?? "session user"} at ${env.coderUrl}; agents act via MCP boundary (${env.coderWorkspaceName})`,
          latencyMs,
        };
      }
      if (response.status === 401 || response.status === 403) {
        return { name, state: "error", detail: `Coder rejected CODER_SESSION_TOKEN (HTTP ${response.status})`, latencyMs };
      }
      return { name, state: unreachableState, detail: `Coder /api/v2/users/me returned HTTP ${response.status}`, latencyMs };
    }

    const { response, latencyMs } = await timedFetch(
      `${env.coderUrl}/api/v2/buildinfo`,
      { headers: { Accept: "application/json" } },
      PROBE_TIMEOUT_MS
    );
    if (response.ok) {
      const info = (await response.json().catch(() => ({}))) as { version?: string };
      return {
        name,
        state: "simulated",
        detail: `Coder reachable at ${env.coderUrl}${info.version ? ` (${info.version})` : ""}; no CODER_SESSION_TOKEN — workspace boundary simulated`,
        latencyMs,
      };
    }
    return { name, state: unreachableState, detail: `Coder buildinfo returned HTTP ${response.status}`, latencyMs };
  } catch (error) {
    return {
      name,
      state: unreachableState,
      detail: `Coder unreachable at ${env.coderUrl} (${describeFetchError(error)})${
        env.demoFallbackEnabled ? " — simulated workspace boundary" : ""
      }`,
    };
  }
}

/** Config-only check: never spends tokens on a health poll. */
export function probeClaude(env: DeskEnv): SponsorHealthEntry {
  const name = "Anthropic Claude";
  if (!env.hasAnthropic) {
    return {
      name,
      state: env.demoFallbackEnabled ? "fallback" : "disabled",
      detail: "ANTHROPIC_API_KEY not configured — deterministic agent fallback",
    };
  }
  if (!env.anthropicApiKey.startsWith("sk-ant-")) {
    return { name, state: "error", detail: "ANTHROPIC_API_KEY is set but not in the expected sk-ant-… format" };
  }
  return { name, state: "live", detail: `Claude configured (model ${env.anthropicModel})` };
}

export function probeYou(env: DeskEnv): SponsorHealthEntry {
  return env.hasYou
    ? { name: "You.com Live Wire", state: "live", detail: "YOU_API_KEY configured — live wire pulls enabled" }
    : { name: "You.com Live Wire", state: "disabled", detail: "YOU_API_KEY not set — optional connector disabled" };
}

export async function probeBrokerage(env: DeskEnv): Promise<SponsorHealthEntry> {
  const adapter = getBrokerageAdapter(env);
  const name = adapter.name === "robinhood_mcp" ? "Brokerage: Robinhood MCP" : "Brokerage: Paper Desk";
  const started = Date.now();
  try {
    const status = await withTimeout(adapter.healthCheck(), PROBE_TIMEOUT_MS, `${adapter.name} health check`);
    return {
      name,
      state: !status.ok ? "error" : status.mode === "simulated" ? "simulated" : "live",
      detail: status.detail,
      latencyMs: Date.now() - started,
    };
  } catch (error) {
    return { name, state: "error", detail: errorMessage(error), latencyMs: Date.now() - started };
  }
}
