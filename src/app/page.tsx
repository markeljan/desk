import { DeskWorkbench } from "@/components/DeskWorkbench";

/**
 * Desk — Governed Agentic Trading Desk.
 * The page is a thin server shell; the split-pane workbench is a client container
 * that polls the control-plane API after mount.
 */
export default function HomePage() {
  return <DeskWorkbench />;
}
