import type { HealthResponse, SponsorHealthEntry } from "@/lib/contracts";
import { getEnv } from "@/lib/env";
import { errorMessage } from "@/lib/db/util";
import { json } from "@/lib/ledger/http";
import { probeBrokerage, probeClaude, probeCoder, probeCognee, probeMongo, probeYou } from "./probes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function settled(result: PromiseSettledResult<SponsorHealthEntry>, name: string): SponsorHealthEntry {
  return result.status === "fulfilled"
    ? result.value
    : { name, state: "error", detail: `health probe crashed: ${errorMessage(result.reason)}` };
}

/** GET /api/health -> HealthResponse (all sponsor probes in parallel, each bounded, < 3s total) */
export async function GET() {
  const env = getEnv();
  const [mongodb, cognee, coder, brokerage] = await Promise.allSettled([
    probeMongo(),
    probeCognee(env),
    probeCoder(env),
    probeBrokerage(env),
  ]);

  const sponsors: HealthResponse["sponsors"] = {
    mongodb: settled(mongodb, "MongoDB Atlas"),
    cognee: settled(cognee, "Cognee Graph Memory"),
    coder: settled(coder, "Coder Boundary"),
    claude: probeClaude(env),
    you: probeYou(env),
    brokerage: settled(brokerage, "Brokerage"),
  };

  const body: HealthResponse = {
    ok: Object.values(sponsors).every((entry) => entry.state !== "error"),
    timestamp: new Date().toISOString(),
    demoFallbackEnabled: env.demoFallbackEnabled,
    brokerageAdapter: env.brokerageAdapter,
    sponsors,
  };
  return json(body);
}
