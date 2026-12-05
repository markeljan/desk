import { createHash, randomUUID } from "node:crypto";
import type {
  ActorIdentity,
  BrokerageExecutionAdapter,
  BrokerageHealthStatus,
  ExecutionReceipt,
  OrderSpec,
} from "@/lib/contracts";
import { getEnv, type DeskEnv } from "@/lib/env";
import {
  BrokerageConfigurationError,
  BrokerageExecutionError,
  assertExecutableOrder,
  assertHumanPmApproval,
  roundCents,
} from "./guards";

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface RobinhoodMcpAdapterOptions {
  /** Override env (tests). Defaults to getEnv() at call time. */
  env?: Pick<DeskEnv, "brokerageAdapter" | "hasRobinhoodMcp" | "robinhoodMcpUrl" | "robinhoodMcpAuthToken" | "adapterTimeoutMs">;
  /** Override fetch (tests). */
  fetchImpl?: FetchLike;
  /** MCP tool used to place orders. Defaults to ROBINHOOD_MCP_ORDER_TOOL or "place_order". */
  toolName?: string;
}

const MCP_PROTOCOL_VERSION = "2025-06-18";
const CLIENT_INFO = { name: "desk-control-plane", version: "0.1.0" };

interface JsonRpcResponse {
  jsonrpc?: string;
  id?: string | number | null;
  result?: Record<string, unknown>;
  error?: { code?: number; message?: string; data?: unknown };
}

/** Parses a JSON or SSE (text/event-stream) MCP Streamable HTTP response body. */
async function readJsonRpc(response: Response, requestId: string): Promise<JsonRpcResponse | null> {
  const text = await response.text();
  if (!text.trim()) return null;
  const contentType = response.headers.get("content-type") ?? "";
  const candidates: unknown[] = [];
  if (contentType.includes("text/event-stream") || /^\s*(event|data):/m.test(text)) {
    for (const block of text.split(/\r?\n\r?\n/)) {
      const data = block
        .split(/\r?\n/)
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trimStart())
        .join("\n");
      if (!data) continue;
      try {
        candidates.push(JSON.parse(data));
      } catch {
        // ignore keep-alive / non-JSON frames
      }
    }
  } else {
    try {
      candidates.push(JSON.parse(text));
    } catch {
      throw new BrokerageExecutionError(`Robinhood MCP returned non-JSON response (HTTP ${response.status})`);
    }
  }
  const flat = candidates.flatMap((c) => (Array.isArray(c) ? c : [c])) as JsonRpcResponse[];
  return flat.find((msg) => msg && String(msg.id) === requestId) ?? flat.find((msg) => msg?.result || msg?.error) ?? null;
}

function num(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  return undefined;
}

function extractToolPayload(result: Record<string, unknown>): Record<string, unknown> {
  const structured = result.structuredContent;
  if (structured && typeof structured === "object" && !Array.isArray(structured)) {
    return structured as Record<string, unknown>;
  }
  const content = Array.isArray(result.content) ? (result.content as Array<Record<string, unknown>>) : [];
  for (const item of content) {
    if (item?.type === "text" && typeof item.text === "string") {
      try {
        const parsed = JSON.parse(item.text);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
      } catch {
        // free-form text
      }
    }
  }
  const text = content
    .filter((item) => item?.type === "text" && typeof item.text === "string")
    .map((item) => item.text as string)
    .join("\n");
  return text ? { message: text } : {};
}

/** Deterministic RFC-4122-shaped id so retries of the same approval are idempotent at the broker. */
function idempotencyRefId(approvalEventId: string): string {
  const h = createHash("sha256").update(`desk-rh-ref:${approvalEventId}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/**
 * Opt-in live brokerage boundary. Places orders through a Robinhood MCP server
 * (MCP Streamable HTTP: initialize -> notifications/initialized -> tools/call).
 *
 * Fires ONLY when ALL hold:
 *   approvedBy.kind === "human" && approvedBy.role === "pm"
 *   BROKERAGE_ADAPTER=robinhood_mcp
 *   ROBINHOOD_MCP_URL + ROBINHOOD_MCP_AUTH_TOKEN configured
 * Every network call is bounded by ADAPTER_TIMEOUT_MS.
 */
export class RobinhoodMcpAdapter implements BrokerageExecutionAdapter {
  readonly name = "robinhood_mcp" as const;

  constructor(private readonly options: RobinhoodMcpAdapterOptions = {}) {}

  private env() {
    return this.options.env ?? getEnv();
  }

  private fetcher(): FetchLike {
    return this.options.fetchImpl ?? ((input, init) => fetch(input, init));
  }

  private toolName(): string {
    return this.options.toolName ?? (process.env.ROBINHOOD_MCP_ORDER_TOOL?.trim() || "place_order");
  }

  private assertOptedIn(): void {
    const env = this.env();
    if (env.brokerageAdapter !== "robinhood_mcp") {
      throw new BrokerageConfigurationError(
        "Robinhood MCP adapter refused: BROKERAGE_ADAPTER is not 'robinhood_mcp' (paper_deterministic is the default safe mode)"
      );
    }
    if (!env.hasRobinhoodMcp) {
      throw new BrokerageConfigurationError(
        "Robinhood MCP adapter refused: ROBINHOOD_MCP_URL and ROBINHOOD_MCP_AUTH_TOKEN must both be configured"
      );
    }
  }

  private async rpc(
    method: string,
    params: Record<string, unknown> | undefined,
    session: { sessionId?: string; protocolVersion?: string },
    signal: AbortSignal,
    notification = false
  ): Promise<{ response: Response; message: JsonRpcResponse | null }> {
    const env = this.env();
    const id = randomUUID();
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${env.robinhoodMcpAuthToken}`,
    };
    if (session.sessionId) headers["Mcp-Session-Id"] = session.sessionId;
    if (session.protocolVersion) headers["MCP-Protocol-Version"] = session.protocolVersion;

    const body = notification
      ? { jsonrpc: "2.0", method, ...(params ? { params } : {}) }
      : { jsonrpc: "2.0", id, method, ...(params ? { params } : {}) };

    const response = await this.fetcher()(env.robinhoodMcpUrl, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal,
    });
    if (response.status === 401 || response.status === 403) {
      throw new BrokerageExecutionError(`Robinhood MCP rejected credentials (HTTP ${response.status})`);
    }
    if (notification) return { response, message: null };
    if (!response.ok) {
      throw new BrokerageExecutionError(`Robinhood MCP ${method} failed (HTTP ${response.status})`);
    }
    return { response, message: await readJsonRpc(response, id) };
  }

  /** initialize handshake; tolerates stateless JSON-RPC bridges that don't implement it. */
  private async openSession(signal: AbortSignal): Promise<{ sessionId?: string; protocolVersion?: string }> {
    const { response, message } = await this.rpc(
      "initialize",
      { protocolVersion: MCP_PROTOCOL_VERSION, capabilities: {}, clientInfo: CLIENT_INFO },
      {},
      signal
    );
    if (message?.error) {
      if (message.error.code === -32601) return {};
      throw new BrokerageExecutionError(`Robinhood MCP initialize error: ${message.error.message ?? "unknown"}`);
    }
    const session = {
      sessionId: response.headers.get("mcp-session-id") ?? undefined,
      protocolVersion:
        typeof message?.result?.protocolVersion === "string" ? (message.result.protocolVersion as string) : undefined,
    };
    await this.rpc("notifications/initialized", undefined, session, signal, true).catch(() => undefined);
    return session;
  }

  async healthCheck(): Promise<BrokerageHealthStatus> {
    const env = this.env();
    if (env.brokerageAdapter !== "robinhood_mcp") {
      return { ok: false, mode: "live", detail: "Robinhood MCP not opted in (BROKERAGE_ADAPTER=paper_deterministic)" };
    }
    if (!env.hasRobinhoodMcp) {
      return { ok: false, mode: "live", detail: "ROBINHOOD_MCP_URL / ROBINHOOD_MCP_AUTH_TOKEN not configured" };
    }
    const timeoutMs = Math.min(env.adapterTimeoutMs, 2500);
    const started = Date.now();
    try {
      const session = await this.openSession(AbortSignal.timeout(timeoutMs));
      return {
        ok: true,
        mode: "live",
        detail: `Robinhood MCP reachable (${Date.now() - started}ms${
          session.protocolVersion ? `, MCP ${session.protocolVersion}` : ""
        }); orders fire only after human PM approval`,
      };
    } catch (error) {
      return { ok: false, mode: "live", detail: `Robinhood MCP unreachable: ${(error as Error).message}` };
    }
  }

  async executeApprovedOrder(params: {
    ticketId: string;
    orderSpec: OrderSpec;
    approvedBy: ActorIdentity;
    approvalEventId: string;
  }): Promise<ExecutionReceipt> {
    const { ticketId, orderSpec, approvedBy, approvalEventId } = params;
    // Order of checks matters: the human-PM gate is evaluated before anything else, and
    // no network call is made unless every guard passes.
    assertHumanPmApproval(this.name, approvedBy);
    this.assertOptedIn();
    assertExecutableOrder(this.name, orderSpec, approvalEventId);

    const env = this.env();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), env.adapterTimeoutMs);
    const refId = idempotencyRefId(approvalEventId);
    const toolName = this.toolName();

    try {
      const session = await this.openSession(controller.signal);
      const args: Record<string, unknown> = {
        symbol: orderSpec.ticker.toUpperCase(),
        side: orderSpec.side.toLowerCase(),
        quantity: orderSpec.quantity,
        type: orderSpec.orderType.toLowerCase(),
        time_in_force: orderSpec.timeInForce === "IOC" ? "ioc" : "gfd",
        ref_id: refId,
      };
      if (orderSpec.orderType === "LIMIT" && orderSpec.limitPrice !== undefined) args.limit_price = orderSpec.limitPrice;

      const { message } = await this.rpc("tools/call", { name: toolName, arguments: args }, session, controller.signal);
      if (!message) throw new BrokerageExecutionError("Robinhood MCP returned an empty tools/call response");
      if (message.error) {
        throw new BrokerageExecutionError(`Robinhood MCP tools/call error: ${message.error.message ?? "unknown"}`, {
          code: message.error.code,
        });
      }
      const result = message.result ?? {};
      const payload = extractToolPayload(result);
      if (result.isError === true) {
        throw new BrokerageExecutionError(
          `Robinhood MCP ${toolName} reported an error: ${String(payload.message ?? payload.error ?? "unknown")}`,
          payload
        );
      }

      const rawState = String(payload.state ?? payload.status ?? "").toLowerCase();
      const status: ExecutionReceipt["status"] =
        rawState === "filled"
          ? "FILLED"
          : ["rejected", "cancelled", "canceled", "failed"].includes(rawState)
            ? "REJECTED"
            : "SUBMITTED";
      const filledQty =
        num(payload.cumulative_quantity ?? payload.filled_quantity ?? payload.filledQty) ??
        (status === "FILLED" ? orderSpec.quantity : 0);
      const avgFillPrice = num(payload.average_price ?? payload.avg_fill_price ?? payload.avgFillPrice ?? payload.price) ?? 0;
      const orderId = payload.id ?? payload.order_id ?? payload.orderId ?? refId;

      return {
        adapterName: this.name,
        externalOrderId: `RH-${String(orderId)}`,
        status,
        filledQty,
        avgFillPrice: roundCents(avgFillPrice),
        totalNotionalUsd: roundCents(filledQty * avgFillPrice),
        executedAt: new Date().toISOString(),
        rawAdapterMeta: {
          venue: "ROBINHOOD_MCP",
          tool: toolName,
          refId,
          brokerState: rawState || null,
          ticketId,
          approvalEventId,
          approvedBy: approvedBy.actorId,
        },
      };
    } catch (error) {
      if (controller.signal.aborted) {
        throw new BrokerageExecutionError(`Robinhood MCP timed out after ${env.adapterTimeoutMs}ms`);
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }
}
