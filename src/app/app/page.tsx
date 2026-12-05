import type { Metadata } from "next";
import { Suspense } from "react";
import { WorkspaceShell } from "@/components/chat/WorkspaceShell";

export const metadata: Metadata = {
  title: "Desk — Apex Ridge Workspace",
  description: "Chat with Coder-isolated Claude desk agents, approve trades, and inspect the hash-chained audit ledger.",
};

/** `/app` — calm Slack-like chat by default; `?mode=desk` opens the full institutional workbench. */
export default function WorkspacePage() {
  return (
    <Suspense fallback={<div className="h-[100dvh] bg-[#0b0e14]" />}>
      <WorkspaceShell />
    </Suspense>
  );
}
