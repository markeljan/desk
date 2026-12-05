# Desk analyst sandbox

Prerequisites: a running Desk control plane, the Coder CLI, and a Coder
provisioner with a Docker daemon. The template clones the published repository;
publish the integrated sources before creating the workspace. For local Coder,
finish initial admin setup on port 7080 after Compose starts.

Use a fresh random MCP-only secret (for example, `openssl rand -hex 32`). Set
`DESK_MCP_SHARED_SECRET` on the control plane and place the same value under
`desk_mcp_shared_secret` in a protected Terraform variables file outside the
repo. Set `CODER_WORKSPACE_NAME=desk-analyst-sandbox` on the control plane.
Treat the template state and provisioning logs as sensitive.

1. Local: `docker compose up -d coder && coder login http://localhost:7080`.
   Coder Cloud: `coder login https://coder.c1.workshop.cdr.dev`.
2. `coder templates push desk-analyst-sandbox --directory infra/coder --variables-file "$DESK_CODER_VARS_FILE" && coder create desk-analyst-sandbox --template desk-analyst-sandbox --parameter desk_api_url="$DESK_WORKSPACE_API_URL"`.
   For local Docker use `http://host.docker.internal:3000/api/agents/mcp`. For
   Cloud use the HTTPS address of the scoped ingress reachable by its provisioner.
3. `coder ssh desk-analyst-sandbox -- 'cd "$HOME/desk" && test -r .mcp.json && test -x node_modules/.bin/tsx && if env | grep -qiE "ROBINHOOD|BROKER|ANTHROPIC|MONGODB"; then echo "Unexpected provider credential"; exit 1; else echo "Desk MCP installed; no provider credentials"; fi'`.

Start the MCP client in `~/desk`. `.mcp.json` launches `tsx mcp/desk-mcp/index.ts`
with the three Desk-scoped environment variables. The unprivileged container
receives no Docker socket and the startup script fails if provider variables
appear. The MCP ingress authenticates the workspace and exposes only ingestion,
memory recall, board posting/claiming, and ticket proposals.

For any non-demo deployment, configure networking or an ingress policy so the
workspace can reach only `/api/agents/mcp/*` on the control plane, not the Desk UI,
raw mutation routes, or data/provider services. The tool allowlist is not a
network firewall. Keep local Docker demos on the paper adapter.
