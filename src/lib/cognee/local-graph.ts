import type { MemoryCitation, MemoryGraphEdge, MemoryGraphNode } from "@/lib/contracts/api";
import type { SanitizedDropDocument } from "@/lib/contracts/ingest";
import { getCollections } from "@/lib/db/mongo";
import type { DropRecord } from "@/lib/pipeline/parsers";
import { extractTickers } from "@/lib/pipeline/sanitizer";

export interface LocalMemory {
  answer: string;
  nodes: MemoryGraphNode[];
  edges: MemoryGraphEdge[];
  citations: MemoryCitation[];
}

interface GraphEntity {
  node: MemoryGraphNode;
  citation: MemoryCitation;
  summary: string;
  tickers: string[];
  drawdown?: number;
}

const policyReferences = (text: string) => [...text.matchAll(/\bpolicy\s*§?\s*(\d+\.\d+)\b/gi)].map((match) => match[1]);
const fillId = (value: string) => value.replace(/^FIX\s*#?\s*/i, "").trim().toUpperCase();
const fillReferences = (text: string) => [...text.matchAll(/\bFIX\s*#\s*([A-Z0-9-]+)\b/gi)].map((match) => fillId(match[1]));
const topicPatterns = [
  ["Export controls", /export[-\s]control|export[-\s]licen[sc]|export[-\s]headline/i],
  ["Earnings", /\bearnings\b/i],
  ["Supply chain", /supply[-\s]chain/i],
] as const;

function field(record: DropRecord, ...names: string[]): string | undefined {
  for (const [key, value] of Object.entries(record)) {
    if (names.includes(key.toLowerCase().replaceAll(" ", "_")) && (typeof value === "string" || typeof value === "number")) {
      const text = String(value).trim();
      if (text) return text;
    }
  }
}

function numeric(value?: string): number | undefined {
  if (!value) return undefined;
  const parsed = Number(value.replace(/[$,%]/g, ""));
  if (Number.isFinite(parsed)) return parsed;
}

function compact(value: string, max = 900): string {
  const text = value.replace(/[`*]/g, "").replace(/\s+/g, " ").trim();
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

function buildGraph(drops: SanitizedDropDocument[]) {
  const entities = new Map<string, GraphEntity>();
  const edges = new Map<string, MemoryGraphEdge>();
  const representedDrops = new Set<string>();

  function add(drop: SanitizedDropDocument, id: string, type: MemoryGraphNode["type"], label: string, excerpt: string, summary: string, tickers: string[] = [], drawdown?: number) {
    if (entities.has(id)) return;
    entities.set(id, {
      node: { id, type, label, sourceDropId: drop.dropId },
      citation: { refId: drop.dropId, label, excerpt: compact(excerpt), sourceType: drop.sourceType },
      summary: compact(summary, 350),
      tickers,
      drawdown,
    });
    if (type !== "ticker") representedDrops.add(drop.dropId);
  }

  function connect(from: string, to: string, relation: string) {
    edges.set(`${from}|${relation}|${to}`, { from, to, relation });
  }

  function addTicker(drop: SanitizedDropDocument, ticker: string) {
    add(drop, `ticker:${ticker}`, "ticker", ticker, drop.sanitizedText, ticker, [ticker]);
  }

  // Prefer the firm mandate when an upload and the mandate describe the same rule.
  const policyFirst = [...drops.filter(({ sourceType }) => sourceType === "firm_policy"),
    ...drops.filter(({ sourceType }) => sourceType !== "firm_policy")];
  for (const drop of policyFirst) {
    for (const ticker of drop.tickers) addTicker(drop, ticker);
    const sections = drop.structuredRecords.flatMap((record) => {
      if (typeof record.heading === "string") return [record];
      const text = typeof record.text === "string" ? record.text : "";
      return text.split(/\n(?=policy\s*§?\s*\d+\.\d+)/i).map((section) => {
        const [heading, ...body] = section.split("\n");
        return { heading, text: body.join("\n") };
      });
    });
    for (const record of sections) {
      const heading = field(record, "heading") ?? "";
      const section = /^policy\s*§?\s*(\d+\.\d+)\b/i.exec(heading);
      if (!section) continue;
      const rule = section[1];
      const label = `Policy §${rule}`;
      if (entities.has(`policy:${rule}`)) continue;
      const body = field(record, "text") ?? heading;
      const ruleTickers = extractTickers(body);
      const excerpt = `${heading}\n${body}`;
      add(drop, `policy:${rule}`, "policy_rule", label, excerpt, excerpt, ruleTickers);
      for (const ticker of ruleTickers) {
        addTicker(drop, ticker);
        connect(`ticker:${ticker}`, `policy:${rule}`, "GOVERNED_BY");
      }
    }
  }

  for (const drop of drops) {
    for (const [index, record] of drop.structuredRecords.entries()) {
      const exec = field(record, "fix_exec_id", "exec_id", "execid", "17");
      const headline = field(record, "headline", "title");
      if (exec) {
        const id = `fill:${fillId(exec)}`;
        const label = `FIX #${fillId(exec)}`;
        const tickers = extractTickers("", [record]);
        const drawdown = numeric(field(record, "drawdown_pct", "drawdown"));
        const pnl = numeric(field(record, "realized_pnl_usd", "realized_pnl"));
        const notes = field(record, "notes", "text", "58") ?? "";
        const date = field(record, "trade_date", "60");
        const context = [date && `on ${date}`, drawdown !== undefined && `recorded a ${drawdown}% drawdown`,
          pnl !== undefined && `realized P&L of ${pnl < 0 ? "−" : ""}$${Math.abs(pnl).toLocaleString("en-US")}`].filter(Boolean).join(", ");
        const summary = `${label}${tickers.length ? ` (${tickers.join(", ")})` : ""}${context ? ` — ${context}` : ""}. ${notes}`;
        add(drop, id, "trade_fill", label, summary, summary, tickers, drawdown);
        for (const ticker of tickers) {
          addTicker(drop, ticker);
          connect(`ticker:${ticker}`, id, drawdown ? "HAD_DRAWDOWN" : "HAS_FILL");
        }
        for (const rule of new Set(policyReferences(notes))) {
          add(drop, `policy:${rule}`, "policy_rule", `Policy §${rule}`, notes, `The blotter references Policy §${rule}.`, tickers);
          connect(id, `policy:${rule}`, /\btrigger(?:ed|s)?\b/i.test(notes) ? "TRIGGERED_RULE" : "GOVERNED_BY");
        }
        for (const [topic, pattern] of topicPatterns) {
          if (!pattern.test(notes)) continue;
          const catalyst = `catalyst:${id}:${topic}`;
          add(drop, catalyst, "catalyst", `${topic} mentioned in ${label}`, notes, notes, tickers);
          connect(id, catalyst, "CITES_CATALYST");
          for (const ticker of tickers) connect(catalyst, `ticker:${ticker}`, "AFFECTS_TICKER");
        }
      } else if (headline) {
        const description = field(record, "summary", "description", "snippet", "text") ?? "";
        const url = field(record, "url", "sourceurl");
        const summary = `${headline}. ${description}`;
        const id = `catalyst:${drop.dropId}:${index}`;
        const tickers = extractTickers(summary, [record]);
        add(drop, id, "catalyst", compact(headline, 120), `${summary}${url ? ` ${url}` : ""}`, summary, tickers);
        for (const ticker of tickers) {
          addTicker(drop, ticker);
          connect(id, `ticker:${ticker}`, "AFFECTS_TICKER");
        }
        for (const reference of fillReferences(summary)) {
          connect(id, `fill:${reference}`, "CITES_FILL");
        }
      }
    }
    if (!representedDrops.has(drop.dropId)) {
      add(drop, `entity:${drop.dropId}`, "entity", drop.sourceName, drop.sanitizedText, drop.sanitizedText, drop.tickers);
      for (const ticker of drop.tickers) connect(`entity:${drop.dropId}`, `ticker:${ticker}`, "MENTIONS_TICKER");
    }
  }

  return { entities, edges: [...edges.values()].filter(({ from, to }) => entities.has(from) && entities.has(to)) };
}

const STOP_WORDS = new Set("a about an and are as at be by cite did do does for from how in is it of on or that the this to was were what when where which who why with".split(" "));
const words = (value: string) => value.toLowerCase().match(/[a-z0-9]+/g) ?? [];

export async function queryLocalGraph(query: string, topK = 5, datasetName?: string): Promise<LocalMemory> {
  const { data_drops } = await getCollections();
  const drops = (await data_drops.find({}, { sort: { createdAt: -1, dropId: 1 } }))
    .filter((drop) => !datasetName || drop.memorySync.datasetName === datasetName);
  const { entities, edges } = buildGraph(drops);
  const terms = new Set(words(query).filter((word) => !STOP_WORDS.has(word)));
  const requestedIds = new Set([
    ...policyReferences(query).map((rule) => `policy:${rule}`),
    ...fillReferences(query).map((id) => `fill:${id}`),
  ]);
  const querySymbols = new Set(query.toUpperCase().match(/[\w]+(?:[.-][A-Z]{1,2}\b)?/g));
  const tickers = new Set([...entities.values()].filter(({ node }) => node.type === "ticker" &&
    querySymbols.has(node.label) && (node.label.length > 2 || query.includes(node.label))).map(({ node }) => node.label));
  const requestedDrops = new Set(query.match(/\bdrop_[\w-]+\b/g));
  const evidence = [...entities.values()].filter(({ node }) => node.type !== "ticker");
  const ranked = evidence.map((entity) => {
    const { node, citation, drawdown } = entity;
    const sourceWords = new Set(words(`${node.label} ${citation.excerpt}`));
    const textMatches = [...terms].filter((term) => sourceWords.has(term)).length;
    const tickerMatch = entity.tickers.some((ticker) => tickers.has(ticker));
    const direct = requestedIds.has(node.id) || (requestedDrops.has(citation.refId) && (!entity.tickers.length || !tickers.size || tickerMatch));
    const score = direct ? 50 + textMatches : tickers.size && !tickerMatch ? 0
      : textMatches * 2 + (tickerMatch ? 7 : 0) + (drawdown && terms.has("drawdown") ? Math.min(Math.abs(drawdown), 10) : 0);
    return { entity, score };
  }).filter(({ score }) => score > 0).sort((a, b) => b.score - a.score || a.entity.node.id.localeCompare(b.entity.node.id));

  const matched = ranked.slice(0, topK).map(({ entity }) => entity);
  const selected = new Set([...matched.map(({ node }) => node.id), ...[...tickers].map((ticker) => `ticker:${ticker}`)]);
  for (const { from, to, relation } of edges) {
    if ((selected.has(from) && entities.get(to)?.node.type === "ticker") ||
        (selected.has(to) && entities.get(from)?.node.type === "ticker") ||
        (relation === "TRIGGERED_RULE" && (matched.some(({ node }) => node.id === from || node.id === to)))) {
      selected.add(from);
      selected.add(to);
    }
  }

  const nodes = [...selected].map((id) => entities.get(id)!.node);
  const related = [...selected].filter((id) => !matched.some(({ node }) => node.id === id))
    .map((id) => entities.get(id)!).filter(({ node }) => node.type !== "ticker");
  const citations = [...matched, ...related].map(({ citation }) => citation);
  return {
    answer: citations.length
      ? [...matched, ...related].slice(0, Math.min(topK + 1, 4)).map(({ summary }) => summary).join("\n\n")
      : "No stored Desk evidence matched this query.",
    nodes,
    edges: edges.filter(({ from, to }) => selected.has(from) && selected.has(to)),
    citations,
  };
}
