import { isGuestAccess } from "./auth/access";
import type { BrokerageAdapterName } from "./contracts";

export interface DeskEnv {
  /** true when the current request runs in safe fallback mode (not an allowlisted operator). */
  guestMode: boolean;
  appUrl: string;
  demoFallbackEnabled: boolean;
  adapterTimeoutMs: number;

  anthropicApiKey: string;
  anthropicModel: string;
  hasAnthropic: boolean;

  mongodbUri: string;
  mongodbDbName: string;
  hasMongoDb: boolean;

  cogneeApiUrl: string;
  cogneeApiKey: string;
  cogneeTenantId: string;
  cogneeDatasetName: string;
  hasCognee: boolean;

  coderUrl: string;
  coderSessionToken: string;
  coderWorkspaceName: string;
  deskMcpSharedSecret: string;
  hasCoder: boolean;

  youApiKey: string;
  hasYou: boolean;

  brokerageAdapter: BrokerageAdapterName;
  robinhoodMcpUrl: string;
  robinhoodMcpAuthToken: string;
  hasRobinhoodMcp: boolean;
}

function cleanUrl(value: string | undefined, fallback: string): string {
  const trimmed = (value ?? "").trim();
  if (!trimmed) return fallback;
  return trimmed.replace(/\/+$/, "");
}

function isPlaceholder(value: string): boolean {
  const v = value.trim();
  if (!v) return true;
  return (
    v.includes("REPLACE_ME") ||
    v.includes("<user>") ||
    v.includes("<password>") ||
    v.includes("<cluster>")
  );
}

function getRawEnv(): DeskEnv {
  const anthropicApiKey = (process.env.ANTHROPIC_API_KEY ?? "").trim();
  const mongodbUri = (process.env.MONGODB_URI ?? "").trim();
  const cogneeApiUrl = cleanUrl(process.env.COGNEE_API_URL, "http://localhost:8000");
  const cogneeApiKey = (process.env.COGNEE_API_KEY ?? "").trim();
  const cogneeTenantId = (process.env.COGNEE_TENANT_ID ?? "").trim();
  const coderUrl = cleanUrl(process.env.CODER_URL, "http://localhost:7080");
  const coderSessionToken = (process.env.CODER_SESSION_TOKEN ?? "").trim();
  const youApiKey = (process.env.YOU_API_KEY ?? "").trim();
  const robinhoodMcpUrl = cleanUrl(process.env.ROBINHOOD_MCP_URL, "");
  const robinhoodMcpAuthToken = (process.env.ROBINHOOD_MCP_AUTH_TOKEN ?? "").trim();

  const rawAdapter = (process.env.BROKERAGE_ADAPTER ?? "paper_deterministic").trim();
  const brokerageAdapter: BrokerageAdapterName =
    rawAdapter === "robinhood_mcp" ? "robinhood_mcp" : "paper_deterministic";

  const parsedTimeout = Number.parseInt(process.env.ADAPTER_TIMEOUT_MS ?? "12000", 10);

  return {
    guestMode: false,
    appUrl: cleanUrl(process.env.NEXT_PUBLIC_APP_URL, "http://localhost:3000"),
    demoFallbackEnabled: (process.env.DEMO_FALLBACK_ENABLED ?? "true").toLowerCase() !== "false",
    adapterTimeoutMs: Number.isFinite(parsedTimeout) && parsedTimeout > 0 ? parsedTimeout : 12000,

    anthropicApiKey,
    anthropicModel: (process.env.ANTHROPIC_MODEL ?? "claude-sonnet-4-20250514").trim(),
    hasAnthropic: !isPlaceholder(anthropicApiKey),

    mongodbUri,
    mongodbDbName: (process.env.MONGODB_DB_NAME ?? "agentic_desk").trim() || "agentic_desk",
    hasMongoDb: !isPlaceholder(mongodbUri) && mongodbUri.startsWith("mongodb"),

    cogneeApiUrl,
    cogneeApiKey,
    cogneeTenantId,
    cogneeDatasetName: (process.env.COGNEE_DATASET_NAME ?? "desk_memory").trim() || "desk_memory",
    hasCognee: Boolean(cogneeApiUrl) && (Boolean(cogneeApiKey) || cogneeApiUrl.includes("localhost")),

    coderUrl,
    coderSessionToken,
    coderWorkspaceName:
      (process.env.CODER_WORKSPACE_NAME ?? "desk-analyst-sandbox").trim() ||
      "desk-analyst-sandbox",
    deskMcpSharedSecret:
      (process.env.DESK_MCP_SHARED_SECRET ?? "dev-desk-mcp-secret").trim() ||
      "dev-desk-mcp-secret",
    hasCoder: Boolean(coderUrl) && !isPlaceholder(coderSessionToken),

    youApiKey,
    hasYou: !isPlaceholder(youApiKey),

    brokerageAdapter,
    robinhoodMcpUrl,
    robinhoodMcpAuthToken,
    hasRobinhoodMcp: Boolean(robinhoodMcpUrl) && !isPlaceholder(robinhoodMcpAuthToken),
  };
}

/**
 * Guests (anyone who is not a signed-in, allowlisted operator) get an env with every
 * external credential blanked, so each adapter takes its deterministic local path and
 * no live sponsor service is ever reached on their behalf.
 */
function toGuestEnv(env: DeskEnv): DeskEnv {
  return {
    ...env,
    guestMode: true,
    demoFallbackEnabled: true,
    anthropicApiKey: "",
    hasAnthropic: false,
    mongodbUri: "",
    hasMongoDb: false,
    cogneeApiKey: "",
    cogneeTenantId: "",
    hasCognee: false,
    coderSessionToken: "",
    hasCoder: false,
    youApiKey: "",
    hasYou: false,
    brokerageAdapter: "paper_deterministic",
    robinhoodMcpUrl: "",
    robinhoodMcpAuthToken: "",
    hasRobinhoodMcp: false,
  };
}

export function getEnv(): DeskEnv {
  const env = getRawEnv();
  return isGuestAccess() ? toGuestEnv(env) : env;
}
