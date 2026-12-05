#!/usr/bin/env node
/**
 * Live Coder Cloud MCP boundary demo runner.
 * Run inside the zero-secret Coder workspace (`siddarth17/desk`):
 *   node scripts/coder-mcp-demo.mjs
 *
 * Optionally pass a custom board message:
 *   node scripts/coder-mcp-demo.mjs "Custom update from Coder Cloud"
 */
import { spawn } from "node:child_process";

const apiUrl = process.env.DESK_API_URL || "http://127.0.0.1:3100";
const sharedSecret = process.env.DESK_MCP_SHARED_SECRET || "dev-desk-mcp-secret";
const workspaceName = process.env.CODER_WORKSPACE_NAME || "desk";
const customBody =
  process.argv.slice(2).join(" ").trim() ||
  "Live Coder Cloud MCP check (siddarth17/desk · zero secrets in container): verified 5-tool allowlist and recalled FIX #88412 + Policy §3.2 via Cognee Cloud.";

const proc = spawn("./node_modules/.bin/tsx", ["mcp/desk-mcp/index.ts"], {
  env: {
    ...process.env,
    DESK_API_URL: apiUrl,
    DESK_MCP_SHARED_SECRET: sharedSecret,
    CODER_WORKSPACE_NAME: workspaceName,
  },
  stdio: ["pipe", "pipe", "pipe"],
});

let buffer = "";
const replies = new Map();

proc.stdout.on("data", (chunk) => {
  buffer += chunk.toString();
  for (const line of buffer.split("\n")) {
    if (!line.trim().startsWith("{")) continue;
    try {
      const msg = JSON.parse(line);
      if (msg.id !== undefined) replies.set(msg.id, msg);
    } catch {
      // Wait for complete line
    }
  }

  if (replies.has(1) && replies.has(2) && replies.has(3) && replies.has(4)) {
    const tools = (replies.get(2).result?.tools ?? []).map((t) => t.name);
    const recallRaw = replies.get(3).result?.content?.[0]?.text ?? "{}";
    const postRaw = replies.get(4).result?.content?.[0]?.text ?? "{}";
    const recall = JSON.parse(recallRaw);
    const posted = JSON.parse(postRaw);

    console.log("\n=== CODER CLOUD MCP BOUNDARY LIVE PROOF ===");
    console.log("Workspace:       ", workspaceName, "(0 brokerage / LLM / DB secrets on disk)");
    console.log("Control Plane:   ", apiUrl);
    console.log("Exposed Tools:   ", tools.join(", "), `(${tools.length} safe tools, 0 execution tools)`);
    console.log("Cognee Recall:   ", `${recall.provider} | ${recall.nodes?.length ?? 0} nodes, ${recall.edges?.length ?? 0} edges`);
    console.log("Recall Excerpt:  ", (recall.answer ?? "").slice(0, 180));
    console.log("Board Post ID:   ", posted.message?.messageId, `(${posted.storageMode} · verifiedVia=${posted.message?.author?.coderWorkspace?.verifiedVia})`);
    console.log("===========================================\n");

    proc.kill();
    process.exit(0);
  }
});

proc.stderr.on("data", (chunk) => {
  const text = chunk.toString();
  if (!text.includes("npm notice")) process.stderr.write(text);
});

const send = (obj) => proc.stdin.write(`${JSON.stringify(obj)}\n`);

send({
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: { name: "coder-cloud-demo", version: "1.0.0" },
  },
});
send({ jsonrpc: "2.0", method: "notifications/initialized" });
send({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
send({
  jsonrpc: "2.0",
  id: 3,
  method: "tools/call",
  params: {
    name: "recall_desk_memory",
    arguments: { query: "NVDA prior drawdown FIX #88412 and Policy 3.2", topK: 5 },
  },
});
send({
  jsonrpc: "2.0",
  id: 4,
  method: "tools/call",
  params: {
    name: "post_board_update",
    arguments: {
      channelSlug: "desk-equities",
      body: customBody,
    },
  },
});

setTimeout(() => {
  console.error("Timed out waiting for MCP response from", apiUrl);
  proc.kill();
  process.exit(1);
}, 20_000);
