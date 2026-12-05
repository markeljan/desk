"use client";

import { AuditDrawer } from "@/components/AuditDrawer";
import { DataPipelinePane } from "@/components/DataPipelinePane";
import { DeliberationBoardPane } from "@/components/DeliberationBoardPane";
import { PaneErrorBoundary } from "@/components/desk/ErrorBoundary";
import { ToastViewport } from "@/components/desk/toast";
import { useDeskController } from "@/components/desk/useDeskController";
import { TopStatusBar } from "@/components/TopStatusBar";

/**
 * Desk workbench — the single client container for the institutional split-pane UI.
 *
 *   ┌──────────────────────────── TopStatusBar ────────────────────────────┐
 *   │ brand · demo flow · safe fallback · seed reset · audit log           │
 *   │ MongoDB Atlas · Cognee Graph · Coder Boundary · Claude · You · Broker │
 *   ├──────────────────────────┬───────────────────────────────────────────┤
 *   │ DataPipelinePane (left)  │ DeliberationBoardPane (right)             │
 *   │ connectors → sanitizer   │ channels · trade tickets · human gate     │
 *   │ → Atlas → Cognee → alpha │ threads · citations · composer            │
 *   └──────────────────────────┴───────────────────────────────────────────┘
 *
 * All server state, polling and mutations live in `useDeskController`; the first
 * render is a deterministic empty shell (data arrives after mount), so there is
 * nothing for hydration to disagree about.
 */
export function DeskWorkbench() {
  const desk = useDeskController();
  const { data } = desk;
  const boardFailure = data.errors.board ?? data.errors.tickets ?? null;
  const boardError = boardFailure ? `Board API unreachable — retrying. ${boardFailure}` : null;

  return (
    <div className="flex h-screen min-h-0 w-full flex-col overflow-hidden bg-[#07090d] text-zinc-200">
      <PaneErrorBoundary label="Status bar">
        <TopStatusBar
          health={data.health}
          healthError={desk.healthError}
          degradedEndpoints={desk.degradedEndpoints}
          storageMode={data.storageMode}
          loaded={data.loaded}
          lastSyncAt={desk.lastSyncAt}
          forceFallback={desk.forceFallback}
          onToggleFallback={desk.setForceFallback}
          onReset={() => {
            void desk.resetDemo();
          }}
          onRunDemo={() => {
            void desk.runFullDemo();
          }}
          onOpenAudit={() => desk.openAudit()}
          demoRun={desk.demoRun}
          busy={desk.busy}
          eventCount={data.events.length}
          verification={data.verification}
        />
      </PaneErrorBoundary>

      <main className="grid min-h-0 flex-1 grid-cols-1 grid-rows-2 lg:grid-cols-[minmax(0,43fr)_minmax(0,57fr)] lg:grid-rows-1">
        <div className="min-h-0 min-w-0 border-b border-zinc-800/80 lg:border-b-0 lg:border-r">
          <PaneErrorBoundary label="Data pipeline">
            <DataPipelinePane
              data={data}
              busy={desk.busy}
              forceFallback={desk.forceFallback}
              memory={desk.memory}
              highlightDropId={desk.highlightDropId}
              lastConnectorResults={desk.lastConnectorResults}
              onRunConnector={desk.runConnector}
              onUploadFile={desk.uploadFile}
              onIngestPaste={desk.ingestPaste}
              onQueryMemory={desk.queryMemory}
              onOpenDrop={desk.openDrop}
              onSynthesize={desk.synthesizeSignal}
              onSendToAgents={desk.sendToAgents}
              onFocusTicket={desk.focusTicket}
            />
          </PaneErrorBoundary>
        </div>

        <div className="min-h-0 min-w-0">
          <PaneErrorBoundary label="Deliberation board">
            <DeliberationBoardPane
              channels={data.channels}
              messages={data.messages}
              tickets={data.tickets}
              signals={data.signals}
              loaded={data.loaded}
              storageMode={data.storageMode}
              error={boardError}
              activeChannel={desk.activeChannel}
              onChannelChange={desk.setActiveChannel}
              unread={desk.unread}
              focus={desk.focus}
              deliberating={desk.deliberating}
              busy={desk.busy}
              onPostMessage={desk.postMessage}
              onTransition={desk.transitionTicket}
              onOpenAudit={desk.openAudit}
              onQueryMemory={desk.queryMemory}
              onOpenDrop={desk.openDrop}
            />
          </PaneErrorBoundary>
        </div>
      </main>

      <PaneErrorBoundary label="Audit ledger">
        <AuditDrawer
          open={desk.audit.open}
          ticketId={desk.audit.ticketId}
          tickets={data.tickets}
          refreshKey={desk.audit.refreshKey}
          onClose={desk.closeAudit}
        />
      </PaneErrorBoundary>

      <ToastViewport
        toasts={desk.toasts}
        onDismiss={desk.dismissToast}
        dock={desk.audit.open ? "left" : "board"}
      />
    </div>
  );
}

export default DeskWorkbench;
