import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { ZodRawShape } from "zod";
import { SAFE_DESK_MCP_TOOLS, toolError } from "./tools";

const server = new McpServer({ name: "desk-control-plane", version: "1.0.0" });
for (const tool of SAFE_DESK_MCP_TOOLS) {
  server.registerTool(tool.name, {
    description: tool.description,
    inputSchema: tool.inputSchema as ZodRawShape,
  }, async (input) => {
    try {
      return { content: [{ type: "text", text: JSON.stringify(await tool.handler(input)) }] };
    } catch (error) {
      return { isError: true, content: [{ type: "text", text: toolError(error) }] };
    }
  });
}

server.connect(new StdioServerTransport()).catch(() => {
  console.error("Could not start Desk MCP.");
  process.exitCode = 1;
});
