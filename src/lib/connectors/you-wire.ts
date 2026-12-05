import type { ConnectorIngestRequest, ConnectorIngestResponse } from "@/lib/contracts/api";
import { getEnv } from "@/lib/env";
import { ingestDrop } from "@/lib/pipeline/ingest-service";
import { isRecord, type DropRecord } from "@/lib/pipeline/parsers";
import { sanitizeText } from "@/lib/pipeline/sanitizer";
import { CONNECTOR_ACTOR, readSeed } from "./seed-connectors";

const DEFAULT_QUERY = "NVDA semiconductor export controls AI data center";

function normalizeHits(data: unknown): DropRecord[] {
  const hits = Array.isArray(data) ? data : isRecord(data) ? data.results ?? data.hits ?? data : undefined;
  const entries = Array.isArray(hits) ? hits : isRecord(hits)
    ? [hits.news, hits.web, hits.knowledge, hits.hits].flatMap((list) => Array.isArray(list) ? list : [])
    : [];
  const articles = new Map<string, DropRecord>();
  for (const entry of entries) {
    if (!isRecord(entry) || typeof entry.url !== "string" || typeof entry.title !== "string" || !entry.title.trim()) continue;
    let url: URL;
    try {
      url = new URL(entry.url);
    } catch {
      continue;
    }
    if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password) continue;
    const contents = isRecord(entry.contents) ? entry.contents : {};
    const snippets = [entry.snippet, entry.snippets, contents.highlights, contents.snippets].flat()
      .filter((snippet): snippet is string => typeof snippet === "string" && Boolean(snippet.trim()));
    const summary = [entry.description, ...new Set(snippets)]
      .filter((snippet): snippet is string => typeof snippet === "string" && Boolean(snippet.trim())).join("\n");
    if (!articles.has(url.href)) articles.set(url.href, { title: entry.title, url: url.href, summary });
    if (articles.size === 5) break;
  }
  return [...articles.values()];
}

export async function ingestYouWire(request: ConnectorIngestRequest): Promise<ConnectorIngestResponse> {
  const env = getEnv();
  const { forceFallback, submittedBy = CONNECTOR_ACTOR } = request;
  const query = sanitizeText(request.query ?? "").text || DEFAULT_QUERY;
  let records: DropRecord[] = [];
  let message: string | undefined;
  if (forceFallback) message = "Demo replay requested. Imported the emulated NVDA market wire.";
  else if (!env.hasYou) message = "YOU_API_KEY is unset. Imported the emulated NVDA market wire.";
  else {
    try {
      const response = await fetch("https://ydc-index.io/v1/search", {
        method: "POST",
        headers: { "X-API-Key": env.youApiKey, "Content-Type": "application/json" },
        body: JSON.stringify({ query, count: 5, freshness: "day" }),
        signal: AbortSignal.timeout(env.adapterTimeoutMs),
        cache: "no-store",
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error("You.com search failed.");
      }
      records = normalizeHits(await response.json());
      if (!records.length) message = "You.com returned no usable results. Imported the emulated NVDA market wire.";
    } catch {
      message = "You.com is unavailable. Imported the emulated NVDA market wire.";
    }
  }

  const live = records.length > 0;
  const seed = live ? undefined : JSON.parse(await readSeed("market_wire")) as DropRecord;
  const result = await ingestDrop({
    sourceType: "you_news",
    sourceName: live ? "You.com Live News Wire" : "You.com Emulated News Wire",
    format: "json",
    rawPayload: seed ? { ...seed, feedMode: "emulated" } : records,
    submittedBy,
  }, { forceFallback });
  return { ...result, connector: "you_news", mode: live ? "live" : "fallback", message };
}
