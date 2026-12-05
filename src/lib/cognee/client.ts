import type { MemoryQueryRequest, MemoryQueryResponse } from "@/lib/contracts/api";
import type { MemorySyncMeta } from "@/lib/contracts/ingest";
import { getEnv, type DeskEnv } from "@/lib/env";
import { isRecord } from "@/lib/pipeline/parsers";
import { sanitizeText } from "@/lib/pipeline/sanitizer";
import { queryLocalGraph } from "./local-graph";

function authHeaders(env: DeskEnv): Headers {
  const headers = new Headers({ Accept: "application/json" });
  if (env.cogneeApiKey) {
    headers.set("X-Api-Key", env.cogneeApiKey);
    const cloud = /(^|\.)cognee\.ai$/i.test(new URL(env.cogneeApiUrl).hostname);
    if (!env.cogneeTenantId && !cloud) headers.set("Authorization", `Bearer ${env.cogneeApiKey}`);
  }
  if (env.cogneeTenantId) headers.set("X-Tenant-Id", env.cogneeTenantId);
  return headers;
}

async function cogneeRequest(
  env: DeskEnv,
  path: string,
  body?: FormData | object,
  timeoutOverrideMs?: number,
): Promise<Response> {
  if (env.guestMode) throw new Error("Cognee is disabled in safe fallback mode.");
  const headers = authHeaders(env);
  let payload: FormData | string | undefined;
  if (body instanceof FormData) payload = body;
  else if (body) {
    headers.set("Content-Type", "application/json");
    payload = JSON.stringify(body);
  }
  const response = await fetch(`${env.cogneeApiUrl}${path}`, {
    method: body ? "POST" : "GET",
    headers,
    body: payload,
    redirect: "follow",
    signal: AbortSignal.timeout(timeoutOverrideMs ?? env.adapterTimeoutMs),
    cache: "no-store",
  });
  if (!response.ok || response.headers.get("Content-Type")?.includes("text/html")) {
    await response.body?.cancel();
    throw new Error(`Cognee request failed with HTTP ${response.status}.`);
  }
  return response;
}

async function checkIndexResult(response: Response): Promise<void> {
  if (response.status === 202) {
    await response.body?.cancel();
    throw new Error("Cognee accepted indexing but did not confirm completion.");
  }
  if (!response.headers.get("Content-Type")?.includes("json")) {
    await response.body?.cancel();
    return;
  }
  const result: unknown = await response.json();
  if (isRecord(result) && (result.error || (typeof result.status === "string" && /error|fail|cancel|pending|running|queued|started/i.test(result.status)))) {
    throw new Error("Cognee did not complete indexing.");
  }
}

export async function addAndCognify(
  dropId: string,
  sanitizedText: string,
  opts: { forceFallback?: boolean } = {},
): Promise<MemorySyncMeta> {
  const env = getEnv();
  const datasetName = env.cogneeDatasetName;
  const started = Date.now();
  let provider: MemorySyncMeta["provider"] = "cognee_live";
  let status: MemorySyncMeta["status"] = "indexed";
  if (opts.forceFallback || env.guestMode) {
    provider = "local_graph_fallback";
    status = "fallback_indexed";
  } else {
    try {
      const form = new FormData();
      form.append("data", new Blob([sanitizedText], { type: "text/plain" }), `${dropId}.txt`);
      form.append("datasetName", datasetName);
      await checkIndexResult(await cogneeRequest(env, "/api/v1/add", form));
      await checkIndexResult(
        await cogneeRequest(env, "/api/v1/cognify", { datasets: [datasetName] }, Math.max(env.adapterTimeoutMs, 25_000)),
      );
    } catch {
      // Local recall reads persisted drops directly, so a separate indexing write is unnecessary.
      if (env.demoFallbackEnabled) provider = "local_graph_fallback";
      status = env.demoFallbackEnabled ? "fallback_indexed" : "failed";
    }
  }
  return { provider, status, datasetName, syncedAt: new Date().toISOString(), latencyMs: Date.now() - started };
}

function completionText(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (Array.isArray(value)) return value.map(completionText).filter(Boolean).join("\n\n");
  if (!isRecord(value)) return "";
  for (const field of ["answer", "results", "result", "searchResult", "search_result", "response", "text", "content", "completion", "message", "data"]) {
    const text = completionText(value[field]);
    if (text) return text;
  }
  return "";
}

export async function queryMemory(request: MemoryQueryRequest): Promise<MemoryQueryResponse> {
  const env = getEnv();
  const query = sanitizeText(request.query).text;
  const topK = request.topK ?? 5;
  const datasetName = request.datasetName ?? env.cogneeDatasetName;
  const started = Date.now();
  const local = await queryLocalGraph(query, topK, datasetName);
  if (!request.forceFallback && !env.guestMode) {
    try {
      const response = await cogneeRequest(env, "/api/v1/search", {
        searchType: "GRAPH_COMPLETION",
        query,
        datasets: [datasetName],
        top_k: topK,
      });
      const liveAnswer = completionText(await response.json());
      if (!liveAnswer) throw new Error("Cognee returned no graph completion.");
      return { ...local, query, provider: "cognee_live", answer: sanitizeText(liveAnswer).text, latencyMs: Date.now() - started };
    } catch {
      if (!env.demoFallbackEnabled) throw new Error("Cognee graph search is unavailable.");
    }
  }
  return { ...local, query, provider: "local_graph_fallback", latencyMs: Date.now() - started };
}

export async function checkCogneeHealth(): Promise<{
  ok: boolean;
  provider: MemorySyncMeta["provider"];
  detail: string;
  latencyMs: number;
}> {
  const env = getEnv();
  const started = Date.now();
  try {
    const response = await cogneeRequest(env, "/health");
    await response.body?.cancel();
    return { ok: true, provider: "cognee_live", detail: "Cognee health endpoint responded.", latencyMs: Date.now() - started };
  } catch {
    return {
      ok: false,
      provider: env.demoFallbackEnabled ? "local_graph_fallback" : "cognee_live",
      detail: env.demoFallbackEnabled ? "Cognee is unavailable. Local graph fallback is enabled." : "Cognee is unavailable.",
      latencyMs: Date.now() - started,
    };
  }
}
