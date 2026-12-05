terraform {
  required_providers {
    coder = {
      source  = "coder/coder"
      version = "~> 2.0"
    }
    docker = {
      source  = "kreuzwerker/docker"
      version = "~> 3.0"
    }
  }
}

variable "desk_mcp_shared_secret" {
  type        = string
  sensitive   = true
  description = "Workspace-scoped Desk MCP credential; never use an application admin or provider token."

  validation {
    condition     = length(trimspace(var.desk_mcp_shared_secret)) >= 32
    error_message = "Use a randomly generated MCP secret of at least 32 characters."
  }
}

variable "docker_socket" {
  type        = string
  default     = ""
  description = "Optional Docker endpoint for the provisioner, not the workspace."
}

provider "docker" {
  host = var.docker_socket != "" ? var.docker_socket : null
}

data "coder_workspace" "desk" {}
data "coder_provisioner" "current" {}

data "coder_parameter" "desk_api_url" {
  name         = "desk_api_url"
  display_name = "Desk MCP API base URL"
  description  = "Use the scoped /api/agents/mcp ingress, not the unrestricted Desk web origin."
  type         = "string"
  default      = "http://host.docker.internal:3000/api/agents/mcp"
  mutable      = true

  validation {
    regex = "^https?://[^/@?#]+/api/agents/mcp/?$"
    error = "Set a Desk URL ending in /api/agents/mcp."
  }
}

data "coder_parameter" "repo_url" {
  name         = "repo_url"
  display_name = "Desk source repository"
  description  = "Public HTTPS clone URL containing the Desk MCP sources."
  type         = "string"
  default      = "https://github.com/markeljan/desk.git"

  validation {
    regex = "^https://[A-Za-z0-9.-]+/[A-Za-z0-9_./-]+\\.git$"
    error = "Use a public HTTPS clone URL without embedded credentials."
  }
}

resource "coder_agent" "desk" {
  os            = "linux"
  arch          = data.coder_provisioner.current.arch
  dir           = "/home/node"
  api_key_scope = "no_user_data"

  env = {
    DESK_API_URL           = data.coder_parameter.desk_api_url.value
    DESK_MCP_SHARED_SECRET = var.desk_mcp_shared_secret
    CODER_WORKSPACE_NAME   = data.coder_workspace.desk.name
  }
}

resource "coder_script" "install_desk" {
  agent_id           = coder_agent.desk.id
  display_name       = "Install Desk MCP"
  run_on_start       = true
  start_blocks_login = true
  script             = <<-SCRIPT
    #!/bin/sh
    set -eu
    if env | grep -qiE 'ROBINHOOD|BROKER|ANTHROPIC|MONGODB'; then
      echo "Unexpected provider credential in workspace environment" >&2
      exit 1
    fi
    if [ ! -d "$HOME/desk/.git" ]; then
      git clone "${data.coder_parameter.repo_url.value}" "$HOME/desk"
    fi
    cd "$HOME/desk"
    ln -sfn /opt/desk-mcp.json .mcp.json
    npx --yes pnpm@12.15.0 install --frozen-lockfile
    test -x node_modules/.bin/tsx
  SCRIPT
}

resource "docker_image" "runner" {
  name         = "node:22-bookworm"
  keep_locally = true
}

resource "docker_volume" "home" {
  name = "desk-home-${data.coder_workspace.desk.id}"
}

resource "docker_container" "desk" {
  count       = data.coder_workspace.desk.start_count
  name        = "desk-analyst-sandbox-${data.coder_workspace.desk.id}"
  image       = docker_image.runner.image_id
  user        = "node"
  working_dir = "/home/node"
  entrypoint  = ["sh", "-c", replace(coder_agent.desk.init_script, "/localhost|127\\.0\\.0\\.1/", "host.docker.internal")]

  # Coder's own bootstrap token is separate from the three Desk variables above.
  env = ["CODER_AGENT_TOKEN=${coder_agent.desk.token}", "HOME=/home/node"]

  host {
    host = "host.docker.internal"
    ip   = "host-gateway"
  }

  mounts {
    type   = "volume"
    source = docker_volume.home.name
    target = "/home/node"
  }

  # Inject the checked-in config without requiring a bind mount on the provisioner host.
  upload {
    file    = "/opt/desk-mcp.json"
    content = file("${path.module}/.mcp.json")
  }
}
