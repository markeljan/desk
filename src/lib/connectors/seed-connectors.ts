import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { ConnectorIngestRequest, ConnectorIngestResponse } from "@/lib/contracts/api";
import type { ActorIdentity } from "@/lib/contracts/board";
import { ingestDrop } from "@/lib/pipeline/ingest-service";

const seeds = {
  ems_fix_blotter: { file: "fix_blotter_q4.csv", name: "Apex Ridge EMS / FIX Blotter Q4", format: "fix" },
  firm_policy: { file: "firm_trading_ethos.md", name: "Apex Ridge Trading Ethos & Risk Mandate", format: "markdown" },
  market_wire: { file: "breaking_nvda_catalyst.json", name: "Apex Institutional Market Wire", format: "json" },
} as const;

export const CONNECTOR_ACTOR: ActorIdentity = {
  actorId: "system:desk-connectors",
  displayName: "Desk Connectors",
  kind: "system",
  role: "data_ingestor",
};

export function readSeed(connector: keyof typeof seeds): Promise<string> {
  return readFile(join(process.cwd(), "src", "data", "seed", seeds[connector].file), "utf8");
}

export async function ingestSeedConnector(
  request: ConnectorIngestRequest & { connector: keyof typeof seeds },
): Promise<ConnectorIngestResponse> {
  const { connector, submittedBy = CONNECTOR_ACTOR, forceFallback } = request;
  const { name, format } = seeds[connector];
  const result = await ingestDrop({
    sourceType: connector,
    sourceName: name,
    format,
    rawPayload: await readSeed(connector),
    submittedBy,
  }, { forceFallback });
  return { ...result, connector, mode: "emulated" };
}
