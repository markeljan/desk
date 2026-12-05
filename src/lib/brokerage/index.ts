import type { BrokerageExecutionAdapter } from "@/lib/contracts";
import { getEnv, type DeskEnv } from "@/lib/env";
import { PaperDeterministicAdapter } from "./paper-adapter";
import { RobinhoodMcpAdapter } from "./robinhood-mcp-adapter";

export * from "./guards";
export * from "./paper-adapter";
export * from "./robinhood-mcp-adapter";

/**
 * Active execution venue. PaperDeterministicAdapter unless BROKERAGE_ADAPTER=robinhood_mcp.
 * (RobinhoodMcpAdapter additionally refuses to fire unless configured and human-PM approved.)
 */
export function getBrokerageAdapter(env: Pick<DeskEnv, "brokerageAdapter"> = getEnv()): BrokerageExecutionAdapter {
  if (env.brokerageAdapter === "robinhood_mcp") return new RobinhoodMcpAdapter();
  return new PaperDeterministicAdapter();
}
