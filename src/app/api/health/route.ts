import type { HealthResponse, SponsorHealthEntry } from "@/lib/contracts";
import { getEnv } from "@/lib/env";
import { errorMessage } from "@/lib/db/util";
import { json } from "@/lib/ledger/http";
import { probeBrokerage, probeClaude, probeCoder, probeCognee, probeMongo, probeYou } from "./probes";
import { withDeskAccess } from "@/lib/auth/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function settled(result: PromiseSettledResult<SponsorHealthEntry>, name: string): SponsorHealthEntry {
  return result.status === "fulfilled"
    ? result.value
    : { name, state: "error", detail: `health probe crashed: ${errorMessage(result.reason)}` };
}

/** GET /api/health -> HealthResponse (all sponsor probes in parallel, each bounded, < 3s total) */
const GUEST_SPONSORS: Array<[keyof HealthResponse["sponsors"], string, SponsorHealthEntry["state"], string]> = [
  ["mongodb", "MongoDB Atlas", "fallback", "isolated in-memory demo store"],
  ["cognee", "Cognee Graph Memory", "fallback", "local entity-edge graph"],
  ["coder", "Coder Boundary", "simulated", "simulated zero-secret workspace"],
  ["claude", "Anthropic Claude", "fallback", "deterministic agent replies"],
  ["you", "You.com Live Wire", "fallback", "emulated NVDA market wire"],
  ["brokerage", "Brokerage", "simulated", "paper deterministic fills"],
];

/** Guests never trigger live sponsor probes; they see the safe fallback each adapter will use. */
function guestHealth(): HealthResponse {
  const sponsors = Object.fromEntries(
    GUEST_SPONSORS.map(([key, name, state, what]) => [
      key,
      { name, state, detail: `Safe fallback mode (sign in with GitHub for the live demo) — ${what}` },
    ])
  ) as HealthResponse["sponsors"];
  return {
    ok: true,
    timestamp: new Date().toISOString(),
    demoFallbackEnabled: true,
    brokerageAdapter: "paper_deterministic",
    sponsors,
  };
}

async function handleGET() {
  const env = getEnv();
  if (env.guestMode) return json(guestHealth());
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

export const GET = withDeskAccess(handleGET);
