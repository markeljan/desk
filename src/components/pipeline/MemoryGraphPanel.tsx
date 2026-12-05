"use client";

import { ArrowRight, ChevronDown, Database, Network, Search } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { MemoryCitation, MemoryGraphEdge, MemoryGraphNode, MemoryQueryResponse } from "@/lib/contracts";
import { fmtInt, fmtMs, sourceTypeLabel, truncate } from "@/components/desk/format";
import type { MemoryGraphPanelProps } from "@/components/desk/types";
import {
  Badge,
  Button,
  Chip,
  EmptyState,
  INPUT_BASE,
  InlineError,
  Num,
  ProgressRail,
  SURFACE_CARD,
  SURFACE_INSET,
  SectionHeader,
  TONE_DOT,
  TONE_HEX,
  TONE_SOFT,
  TONE_SOFT_HOVER,
  cn,
  type Tone,
} from "@/components/desk/ui";

/* ───────────────────────────── constants ───────────────────────────── */

type NodeType = MemoryGraphNode["type"];

const PRESET_QUERIES: readonly string[] = [
  "NVDA prior drawdown FIX #88412 and Policy 3.2",
  "Semiconductor sector exposure rules",
  "Blackwell catalyst vs export-control risk",
  "Human approval boundary Policy 3.3",
];

const NODE_TONE: Record<NodeType, Tone> = {
  ticker: "bright",
  trade_fill: "cyan",
  policy_rule: "amber",
  catalyst: "emerald",
  entity: "zinc",
};

const NODE_TYPE_LABEL: Record<NodeType, string> = {
  ticker: "Ticker",
  trade_fill: "Trade Fill",
  policy_rule: "Policy Rule",
  catalyst: "Catalyst",
  entity: "Entity",
};

/** Ring order around the hub. */
const TYPE_ORDER: Record<NodeType, number> = {
  trade_fill: 0,
  policy_rule: 1,
  catalyst: 2,
  ticker: 3,
  entity: 4,
};

const LEGEND_TYPES: readonly NodeType[] = ["ticker", "trade_fill", "policy_rule", "catalyst", "entity"];

const VIEW_W = 560;
const VIEW_H = 280;
const CENTER_X = 280;
const CENTER_Y = 140;
const MAX_RING_NODES = 13; // hub + 13 = 14 rendered nodes
const NODE_H = 20;
const HUB_H = 24;
/** Monospace advance widths at the SVG font sizes used below (10px / 10.5px bold). */
const NODE_CHAR_W = 6.05;
const HUB_CHAR_W = 6.7;
const MAX_TOPOLOGY_ROWS = 8;
const MAX_CITATIONS = 8;
/** Above this many drawn edges, relation labels only show for the hovered node. */
const MAX_ALWAYS_LABELLED_EDGES = 12;

const EDGE_STROKE = "#3f3f46"; // zinc-700
const EDGE_LABEL_FILL = "#71717a"; // zinc-500
const EDGE_LABEL_ACTIVE_FILL = "#67e8f9"; // cyan-300
const CANVAS_HEX = "#07090d";
const PANEL_HEX = "#0d1117";

/* ───────────────────────────── deterministic layout ───────────────────────────── */

interface PlacedNode {
  node: MemoryGraphNode;
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  isHub: boolean;
}

interface PlacedEdge {
  key: string;
  edge: MemoryGraphEdge;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  labelX: number;
  labelY: number;
  label: string;
}

interface GraphLayout {
  nodes: PlacedNode[];
  edges: PlacedEdge[];
  hiddenNodeCount: number;
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/** Fraction of the centre-to-centre vector that lies inside a node's (padded) pill. */
function boundaryFraction(dx: number, dy: number, w: number, h: number): number {
  const halfW = w / 2 + 3;
  const halfH = h / 2 + 3;
  const fx = dx === 0 ? Number.POSITIVE_INFINITY : halfW / Math.abs(dx);
  const fy = dy === 0 ? Number.POSITIVE_INFINITY : halfH / Math.abs(dy);
  const fraction = Math.min(fx, fy);
  return Number.isFinite(fraction) ? fraction : 1;
}

/**
 * Hub-and-ellipse layout. Pure and deterministic: identical input always yields
 * identical coordinates (no randomness, no measurement, no clock).
 */
function layoutGraph(rawNodes: MemoryGraphNode[], rawEdges: MemoryGraphEdge[]): GraphLayout {
  const seen = new Set<string>();
  const nodes = rawNodes.filter((node) => {
    if (seen.has(node.id)) return false;
    seen.add(node.id);
    return true;
  });
  if (nodes.length === 0) return { nodes: [], edges: [], hiddenNodeCount: 0 };

  const degree = new Map<string, number>();
  for (const node of nodes) degree.set(node.id, 0);
  for (const edge of rawEdges) {
    if (edge.from === edge.to) continue;
    if (degree.has(edge.from)) degree.set(edge.from, (degree.get(edge.from) ?? 0) + 1);
    if (degree.has(edge.to)) degree.set(edge.to, (degree.get(edge.to) ?? 0) + 1);
  }

  let maxDegree = 0;
  for (const value of degree.values()) maxDegree = Math.max(maxDegree, value);
  const tied = nodes.filter((node) => (degree.get(node.id) ?? 0) === maxDegree);
  const hub = tied.find((node) => node.type === "ticker") ?? tied[0] ?? nodes[0];

  const others = nodes
    .filter((node) => node.id !== hub.id)
    .sort((a, b) => TYPE_ORDER[a.type] - TYPE_ORDER[b.type] || compareText(a.label, b.label));
  const ring = others.slice(0, MAX_RING_NODES);
  const count = ring.length;

  // Dense rings stagger alternate nodes onto an inner ellipse and shorten labels
  // so pills never collide.
  const crowded = count > 8;
  const maxChars = count > 10 ? 12 : count > 8 ? 14 : 22;

  const placed: PlacedNode[] = [];
  const hubText = truncate(hub.label, maxChars);
  placed.push({
    node: hub,
    x: CENTER_X,
    y: CENTER_Y,
    w: round1(Math.max(48, hubText.length * HUB_CHAR_W + 20)),
    h: HUB_H,
    text: hubText,
    isHub: true,
  });

  ring.forEach((node, index) => {
    const angle = -Math.PI / 2 + (2 * Math.PI * index) / count;
    const inner = crowded && index % 2 === 1;
    const rx = inner ? 115 : 210;
    const ry = inner ? 60 : 100;
    const text = truncate(node.label, maxChars);
    const w = round1(Math.max(40, text.length * NODE_CHAR_W + 16));
    placed.push({
      node,
      x: round1(clamp(CENTER_X + rx * Math.cos(angle), w / 2 + 4, VIEW_W - w / 2 - 4)),
      y: round1(clamp(CENTER_Y + ry * Math.sin(angle), NODE_H / 2 + 4, VIEW_H - NODE_H / 2 - 4)),
      w,
      h: NODE_H,
      text,
      isHub: false,
    });
  });

  const byId = new Map<string, PlacedNode>();
  for (const item of placed) byId.set(item.node.id, item);

  const pairCount = new Map<string, number>();
  const edges: PlacedEdge[] = [];
  rawEdges.forEach((edge, index) => {
    const a = byId.get(edge.from);
    const b = byId.get(edge.to);
    if (!a || !b || a === b) return;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const trimA = boundaryFraction(dx, dy, a.w, a.h);
    const trimB = boundaryFraction(dx, dy, b.w, b.h);
    if (trimA + trimB >= 0.96) return; // pills touch: nothing visible to draw

    const x1 = a.x + dx * trimA;
    const y1 = a.y + dy * trimA;
    const x2 = b.x - dx * trimB;
    const y2 = b.y - dy * trimB;

    // Stack labels of parallel edges (A→B and B→A) instead of overprinting them.
    const pairKey = edge.from < edge.to ? `${edge.from}|${edge.to}` : `${edge.to}|${edge.from}`;
    const stackIndex = pairCount.get(pairKey) ?? 0;
    pairCount.set(pairKey, stackIndex + 1);

    edges.push({
      key: `${edge.from}>${edge.to}>${edge.relation}>${index}`,
      edge,
      x1: round1(x1),
      y1: round1(y1),
      x2: round1(x2),
      y2: round1(y2),
      labelX: round1((x1 + x2) / 2),
      labelY: round1((y1 + y2) / 2 + stackIndex * 10),
      label: truncate(edge.relation, 20),
    });
  });

  return { nodes: placed, edges, hiddenNodeCount: others.length - ring.length };
}

/* ───────────────────────────── entity-edge SVG ───────────────────────────── */

function EntityEdgeGraph({
  layout,
  activeNodeId,
  onActiveChange,
  onActivate,
}: {
  layout: GraphLayout;
  activeNodeId: string | null;
  onActiveChange: (nodeId: string | null) => void;
  onActivate: (node: MemoryGraphNode) => void;
}) {
  const reactId = useId();
  const markerId = `desk-mem-arrow-${reactId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const markerActiveId = `${markerId}-on`;

  const related = useMemo(() => {
    if (!activeNodeId) return null;
    const ids = new Set<string>([activeNodeId]);
    for (const item of layout.edges) {
      if (item.edge.from === activeNodeId) ids.add(item.edge.to);
      if (item.edge.to === activeNodeId) ids.add(item.edge.from);
    }
    return ids;
  }, [activeNodeId, layout.edges]);

  const labelEverything = layout.edges.length <= MAX_ALWAYS_LABELLED_EDGES;

  return (
    <svg
      viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
      width="100%"
      preserveAspectRatio="xMidYMid meet"
      role="group"
      aria-label="Entity-edge memory graph"
      className="block h-auto select-none"
    >
      <defs>
        <marker id={markerId} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto">
          <path d="M0.5 1 L7 4 L0.5 7 z" fill="#52525b" />
        </marker>
        <marker id={markerActiveId} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto">
          <path d="M0.5 1 L7 4 L0.5 7 z" fill={TONE_HEX.cyan} />
        </marker>
      </defs>

      <g>
        {layout.edges.map((item) => {
          const on = activeNodeId !== null && (item.edge.from === activeNodeId || item.edge.to === activeNodeId);
          const dim = activeNodeId !== null && !on;
          return (
            <line
              key={item.key}
              x1={item.x1}
              y1={item.y1}
              x2={item.x2}
              y2={item.y2}
              stroke={on ? TONE_HEX.cyan : EDGE_STROKE}
              strokeWidth={on ? 1.25 : 1}
              strokeLinecap="round"
              opacity={dim ? 0.3 : 1}
              markerEnd={`url(#${on ? markerActiveId : markerId})`}
              className={on ? "desk-animate-dash" : undefined}
            />
          );
        })}
      </g>

      <g pointerEvents="none">
        {layout.edges.map((item) => {
          const on = activeNodeId !== null && (item.edge.from === activeNodeId || item.edge.to === activeNodeId);
          if (!on && (!labelEverything || activeNodeId !== null)) return null;
          return (
            <text
              key={item.key}
              x={item.labelX}
              y={item.labelY}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize="8.5"
              fill={on ? EDGE_LABEL_ACTIVE_FILL : EDGE_LABEL_FILL}
              stroke={CANVAS_HEX}
              strokeWidth={3}
              strokeLinejoin="round"
              className="desk-num"
              style={{ paintOrder: "stroke" }}
            >
              {item.label}
            </text>
          );
        })}
      </g>

      <g>
        {layout.nodes.map((item) => {
          const { node } = item;
          const color = TONE_HEX[NODE_TONE[node.type]];
          const active = activeNodeId === node.id;
          const dim = related !== null && !related.has(node.id);
          const radius = item.isHub ? 7 : 5;
          return (
            <g
              key={node.id}
              role="button"
              tabIndex={0}
              aria-label={`${NODE_TYPE_LABEL[node.type]}: ${node.label}. ${
                node.sourceDropId ? "Open source drop" : "Query the graph for this entity"
              }`}
              transform={`translate(${item.x} ${item.y})`}
              opacity={dim ? 0.3 : 1}
              className="cursor-pointer outline-none"
              onMouseEnter={() => onActiveChange(node.id)}
              onMouseLeave={() => onActiveChange(null)}
              onFocus={() => onActiveChange(node.id)}
              onBlur={() => onActiveChange(null)}
              onClick={() => onActivate(node)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onActivate(node);
                }
              }}
            >
              <title>
                {`${NODE_TYPE_LABEL[node.type]} · ${node.label}${
                  node.sourceDropId ? " — click to open the source drop" : " — click to query the graph"
                }`}
              </title>
              <rect x={-item.w / 2} y={-item.h / 2} width={item.w} height={item.h} rx={radius} fill={PANEL_HEX} />
              <rect
                x={-item.w / 2}
                y={-item.h / 2}
                width={item.w}
                height={item.h}
                rx={radius}
                fill={color}
                fillOpacity={active ? 0.26 : item.isHub ? 0.18 : 0.12}
                stroke={color}
                strokeWidth={active ? 1.75 : item.isHub ? 1.5 : 1}
              />
              <text
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={item.isHub ? "10.5" : "10"}
                fontWeight={item.isHub ? 700 : 500}
                fill="#f4f4f5"
                className="desk-num"
                pointerEvents="none"
              >
                {item.text}
              </text>
            </g>
          );
        })}
      </g>
    </svg>
  );
}

/* ───────────────────────────── topology pills ───────────────────────────── */

function TopologyPill({
  node,
  align = "left",
  onActivate,
  onActiveChange,
}: {
  node: MemoryGraphNode;
  align?: "left" | "right";
  onActivate: (node: MemoryGraphNode) => void;
  onActiveChange: (nodeId: string | null) => void;
}) {
  const tone = NODE_TONE[node.type];
  return (
    <button
      type="button"
      title={`${NODE_TYPE_LABEL[node.type]} · ${node.label}`}
      onClick={() => onActivate(node)}
      onMouseEnter={() => onActiveChange(node.id)}
      onMouseLeave={() => onActiveChange(null)}
      onFocus={() => onActiveChange(node.id)}
      onBlur={() => onActiveChange(null)}
      className={cn(
        "desk-num inline-flex h-5 min-w-0 max-w-[38%] shrink items-center rounded-[4px] border px-1.5 text-[10.5px] font-medium leading-none transition-colors duration-150",
        align === "right" ? "justify-end" : "",
        TONE_SOFT[tone],
        TONE_SOFT_HOVER[tone]
      )}
    >
      <span className="truncate">{node.label}</span>
    </button>
  );
}

/* ───────────────────────────── citations ───────────────────────────── */

function CitationRow({
  citation,
  isDrop,
  expanded,
  onToggle,
  onOpenDrop,
  onQuery,
}: {
  citation: MemoryCitation;
  isDrop: boolean;
  expanded: boolean;
  onToggle: () => void;
  onOpenDrop: (dropId: string) => void;
  onQuery: (query: string) => void;
}) {
  const fromGraph = citation.sourceType === "cognee_graph";
  return (
    <li className="overflow-hidden rounded border border-zinc-800/80 bg-[#0d1117] transition-colors hover:border-zinc-700">
      <button
        type="button"
        aria-expanded={isDrop ? undefined : expanded}
        title={isDrop ? "Open source drop in the pipeline feed" : expanded ? "Collapse excerpt" : "Expand excerpt"}
        onClick={() => (isDrop ? onOpenDrop(citation.refId) : onToggle())}
        className="group/cite block w-full min-w-0 px-2.5 py-2 text-left transition-colors hover:bg-zinc-800/30"
      >
        <span className="flex min-w-0 items-center gap-2">
          <span className="min-w-0 truncate text-[12px] font-semibold text-zinc-100">{citation.label}</span>
          {fromGraph ? (
            <Badge tone="cyan" icon={Network}>
              Cognee Graph
            </Badge>
          ) : (
            <Badge tone="zinc">{sourceTypeLabel(citation.sourceType)}</Badge>
          )}
          <span className="ml-auto inline-flex shrink-0 items-center text-zinc-600 transition-colors group-hover/cite:text-zinc-300">
            {isDrop ? (
              <Database aria-hidden className="h-3 w-3" />
            ) : (
              <ChevronDown
                aria-hidden
                className={cn("h-3.5 w-3.5 transition-transform duration-150", expanded ? "rotate-180" : "")}
              />
            )}
          </span>
        </span>
        {citation.excerpt && !expanded ? (
          <span className="mt-1 block break-words text-[11.5px] leading-4 text-zinc-400 line-clamp-2">
            {citation.excerpt}
          </span>
        ) : null}
        {citation.refId ? (
          <span className="desk-num mt-1 block truncate text-[10px] text-zinc-600">{citation.refId}</span>
        ) : null}
      </button>
      {expanded && !isDrop ? (
        <div className="desk-animate-fade-in space-y-2 border-t border-zinc-800/80 bg-[#07090d] px-2.5 py-2">
          <p className="whitespace-pre-wrap break-words text-[11.5px] leading-[17px] text-zinc-300">
            {citation.excerpt || "No excerpt returned for this citation."}
          </p>
          <Button variant="cyan" size="xs" icon={Network} onClick={() => onQuery(citation.label)}>
            Query graph for this
          </Button>
        </div>
      ) : null}
    </li>
  );
}

/* ───────────────────────────── result card ───────────────────────────── */

function MemoryResultCard({
  result,
  dropIds,
  dimmed,
  onQuery,
  onOpenDrop,
}: {
  result: MemoryQueryResponse;
  dropIds: ReadonlySet<string>;
  dimmed: boolean;
  onQuery: (query: string) => void;
  onOpenDrop: (dropId: string) => void;
}) {
  const [activeNodeId, setActiveNodeId] = useState<string | null>(null);
  const [openCitation, setOpenCitation] = useState<number | null>(null);

  // A fresh result invalidates hover + expansion state from the previous one.
  useEffect(() => {
    setActiveNodeId(null);
    setOpenCitation(null);
  }, [result]);

  const layout = useMemo(() => layoutGraph(result.nodes, result.edges), [result.nodes, result.edges]);
  const nodeById = useMemo(() => {
    const map = new Map<string, MemoryGraphNode>();
    for (const node of result.nodes) if (!map.has(node.id)) map.set(node.id, node);
    return map;
  }, [result.nodes]);

  const activateNode = (node: MemoryGraphNode) => {
    if (node.sourceDropId) onOpenDrop(node.sourceDropId);
    else if (node.label.trim().length > 0) onQuery(node.label);
  };

  const live = result.provider === "cognee_live";
  const hasNodes = result.nodes.length > 0;
  const topologyEdges = result.edges.slice(0, MAX_TOPOLOGY_ROWS);
  const hiddenTopology = result.edges.length - topologyEdges.length;
  const citations = result.citations.slice(0, MAX_CITATIONS);
  const hiddenCitations = result.citations.length - citations.length;

  return (
    <div
      className={cn(SURFACE_CARD, "overflow-hidden transition-opacity duration-200", dimmed ? "opacity-60" : "")}
      aria-busy={dimmed || undefined}
    >
      {/* 1 · meta bar */}
      <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 border-b border-zinc-800/80 px-3 py-2">
        {live ? (
          <Badge tone="cyan" dot pulse>
            Cognee Graph · Live
          </Badge>
        ) : (
          <Badge tone="amber" dot>
            Local Graph · Fallback
          </Badge>
        )}
        <Num className="text-[11px] font-medium text-zinc-200" title="Memory query latency">
          {fmtMs(result.latencyMs)}
        </Num>
        <Num className="text-[11px] text-zinc-500">
          {fmtInt(result.nodes.length)} nodes · {fmtInt(result.edges.length)} edges · {fmtInt(result.citations.length)}{" "}
          citations
        </Num>
        {result.query ? (
          <span className="ml-auto min-w-0 max-w-[46%] truncate text-[11px] text-zinc-500" title={result.query}>
            “{result.query}”
          </span>
        ) : null}
      </div>

      <div className="space-y-3 p-3">
        {/* 2 · graph completion */}
        <div className="min-w-0">
          <div className="desk-label">Graph Completion</div>
          {result.answer.trim().length > 0 ? (
            <p className="mt-1 max-h-40 overflow-y-auto whitespace-pre-wrap break-words pr-1 text-[12.5px] leading-[19px] text-zinc-200">
              {result.answer}
            </p>
          ) : (
            <p className="mt-1 text-[12px] text-zinc-500">No completion text returned.</p>
          )}
        </div>

        {hasNodes ? (
          <>
            {/* 3 · entity-edge graph */}
            <div className="min-w-0">
              <div className="flex items-center justify-between gap-2">
                <div className="desk-label">Entity-Edge Graph</div>
                <span className="truncate text-[10.5px] text-zinc-600">
                  Hover to trace edges · click a node to open its drop or re-query
                </span>
              </div>
              <div className={cn(SURFACE_INSET, "desk-grid-bg mt-1 overflow-hidden")}>
                <EntityEdgeGraph
                  layout={layout}
                  activeNodeId={activeNodeId}
                  onActiveChange={setActiveNodeId}
                  onActivate={activateNode}
                />
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                {LEGEND_TYPES.map((type) => (
                  <span key={type} className="inline-flex items-center gap-1 text-[10.5px] text-zinc-500">
                    <span aria-hidden className={cn("h-1.5 w-1.5 rounded-full", TONE_DOT[NODE_TONE[type]])} />
                    {NODE_TYPE_LABEL[type]}
                  </span>
                ))}
                {layout.hiddenNodeCount > 0 ? (
                  <Num className="ml-auto text-[10.5px] text-zinc-500">+{fmtInt(layout.hiddenNodeCount)} more nodes</Num>
                ) : null}
              </div>
            </div>

            {/* 4 · edge topology pills */}
            {result.edges.length > 0 ? (
              <div className="min-w-0">
                <div className="desk-label">Edge Topology</div>
                <ul className="mt-1 space-y-1">
                  {topologyEdges.map((edge, index) => {
                    const from = nodeById.get(edge.from);
                    const to = nodeById.get(edge.to);
                    if (!from || !to) return null;
                    const traced = activeNodeId !== null && (edge.from === activeNodeId || edge.to === activeNodeId);
                    return (
                      <li key={`${edge.from}>${edge.to}>${edge.relation}>${index}`} className="flex min-w-0 items-center gap-1.5">
                        <TopologyPill node={from} onActivate={activateNode} onActiveChange={setActiveNodeId} />
                        <span className="flex min-w-[72px] flex-1 items-center gap-1">
                          <span aria-hidden className={cn("h-px min-w-[6px] flex-1", traced ? "bg-cyan-500/60" : "bg-zinc-800")} />
                          <span
                            className={cn(
                              "desk-num max-w-[170px] shrink truncate text-[10px]",
                              traced ? "text-cyan-300" : "text-zinc-500"
                            )}
                            title={edge.relation}
                          >
                            {edge.relation}
                          </span>
                          <span aria-hidden className={cn("h-px min-w-[6px] flex-1", traced ? "bg-cyan-500/60" : "bg-zinc-800")} />
                          <ArrowRight
                            aria-hidden
                            className={cn("-ml-1 h-3 w-3 shrink-0", traced ? "text-cyan-400" : "text-zinc-600")}
                          />
                        </span>
                        <TopologyPill node={to} align="right" onActivate={activateNode} onActiveChange={setActiveNodeId} />
                      </li>
                    );
                  })}
                </ul>
                {hiddenTopology > 0 ? (
                  <Num className="mt-1 block text-[10.5px] text-zinc-500">+{fmtInt(hiddenTopology)} more edges</Num>
                ) : null}
              </div>
            ) : null}
          </>
        ) : (
          /* 5 · no entities */
          <div className={cn(SURFACE_INSET, "px-3 py-2.5 text-[12px] text-zinc-500")}>
            No graph entities returned for this query.
          </div>
        )}

        {/* 6 · citations */}
        {result.citations.length > 0 ? (
          <div className="min-w-0">
            <div className="flex items-center justify-between gap-2">
              <div className="desk-label">Citations</div>
              <Num className="text-[10.5px] text-zinc-600">{fmtInt(result.citations.length)}</Num>
            </div>
            <ul className="mt-1 space-y-1">
              {citations.map((citation, index) => (
                <CitationRow
                  key={`${citation.refId}:${index}`}
                  citation={citation}
                  isDrop={citation.refId.length > 0 && dropIds.has(citation.refId)}
                  expanded={openCitation === index}
                  onToggle={() => setOpenCitation((current) => (current === index ? null : index))}
                  onOpenDrop={onOpenDrop}
                  onQuery={onQuery}
                />
              ))}
            </ul>
            {hiddenCitations > 0 ? (
              <Num className="mt-1 block text-[10.5px] text-zinc-500">+{fmtInt(hiddenCitations)} more citations</Num>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/* ───────────────────────────── panel ───────────────────────────── */

export function MemoryGraphPanel({ memory, forceFallback, drops, onQuery, onOpenDrop }: MemoryGraphPanelProps) {
  const rootRef = useRef<HTMLElement>(null);
  const [draft, setDraft] = useState(memory.query);

  // The query can be launched from anywhere (board citation chip, drop row,
  // signal insight): mirror it into the search box each time one is launched.
  useEffect(() => {
    setDraft(memory.query);
  }, [memory.nonce, memory.query]);

  useEffect(() => {
    if (memory.nonce > 0) {
      rootRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    }
  }, [memory.nonce]);

  const dropIds = useMemo(() => new Set(drops.map((drop) => drop.dropId)), [drops]);

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const query = draft.trim();
    if (query.length === 0 || memory.loading) return;
    onQuery(query);
  };

  const runPreset = (preset: string) => {
    setDraft(preset);
    onQuery(preset);
  };

  const { result } = memory;

  return (
    <section ref={rootRef} className="scroll-mt-3 space-y-2.5" aria-label="Cognee memory graph">
      <SectionHeader
        index="04"
        title="Cognee Memory Graph"
        icon={Network}
        tone="cyan"
        subtitle="GRAPH_COMPLETION over fills ↔ policy ↔ catalysts"
      />

      <form onSubmit={submit} className="flex min-w-0 items-center gap-1.5">
        <div className="relative min-w-0 flex-1">
          <Search
            aria-hidden
            className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500"
          />
          <input
            type="text"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Ask the desk memory graph…"
            aria-label="Memory graph query"
            autoComplete="off"
            spellCheck={false}
            maxLength={400}
            className={cn(INPUT_BASE, "h-8 pl-8")}
          />
        </div>
        <Button
          type="submit"
          variant="cyan"
          size="md"
          icon={Network}
          loading={memory.loading}
          disabled={draft.trim().length === 0}
        >
          Query Graph
        </Button>
      </form>

      <div className="flex min-w-0 flex-wrap gap-1.5">
        {PRESET_QUERIES.map((preset) => (
          <Chip
            key={preset}
            tone="cyan"
            active={memory.query === preset}
            disabled={memory.loading}
            title={preset}
            onClick={() => runPreset(preset)}
          >
            {preset}
          </Chip>
        ))}
      </div>

      {forceFallback ? (
        <div className="flex items-center gap-1.5 text-[11px] leading-4 text-amber-300/90">
          <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
          Safe Fallback on — queries use the local entity-edge graph
        </div>
      ) : null}

      {memory.loading ? (
        <div className="space-y-1.5" role="status">
          <ProgressRail tone="cyan" />
          <div className="text-[11.5px] text-cyan-300/90">Traversing graph…</div>
        </div>
      ) : null}

      {memory.error ? <InlineError message={memory.error} /> : null}

      {result ? (
        <MemoryResultCard
          result={result}
          dropIds={dropIds}
          dimmed={memory.loading}
          onQuery={onQuery}
          onOpenDrop={onOpenDrop}
        />
      ) : !memory.loading ? (
        <EmptyState
          icon={Network}
          title="Query the desk memory graph"
          hint="Cognee links historical FIX fills, the firm risk mandate and live catalysts into one graph the agents cite."
        />
      ) : null}
    </section>
  );
}
