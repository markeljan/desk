"use client";

import { AlertTriangle, RotateCcw } from "lucide-react";
import { Component, type ErrorInfo, type ReactNode } from "react";

interface PaneErrorBoundaryProps {
  /** Shown in the fallback so the operator knows which pane recovered. */
  label: string;
  children: ReactNode;
}

interface PaneErrorBoundaryState {
  error: Error | null;
}

/**
 * Per-pane safety net. A render bug in one pane degrades to a compact, recoverable
 * notice instead of unmounting the whole desk mid-demo. Polling keeps running in
 * the workbench, so "Reload pane" re-renders with fresh data.
 */
export class PaneErrorBoundary extends Component<PaneErrorBoundaryProps, PaneErrorBoundaryState> {
  state: PaneErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): PaneErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // Surface for debugging without throwing past the boundary.
    console.warn(`[desk] ${this.props.label} pane recovered from a render error`, error, info.componentStack);
  }

  private readonly reset = (): void => {
    this.setState({ error: null });
  };

  render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="flex h-full min-h-[160px] w-full items-center justify-center bg-[#0d1117] p-6">
        <div className="w-full max-w-sm rounded-md border border-amber-500/30 bg-amber-500/[0.06] p-4 text-center">
          <AlertTriangle aria-hidden className="mx-auto h-4 w-4 text-amber-400" />
          <div className="mt-2 text-[12.5px] font-semibold text-zinc-100">{this.props.label} hit a display error</div>
          <div className="desk-num mt-1 break-words text-[11px] leading-4 text-zinc-500">{error.message}</div>
          <button
            type="button"
            onClick={this.reset}
            className="mt-3 inline-flex h-7 items-center gap-1.5 rounded border border-zinc-700/80 bg-[#151b23] px-2.5 text-[12px] font-semibold text-zinc-200 transition-colors hover:border-zinc-600 hover:bg-zinc-800/80"
          >
            <RotateCcw aria-hidden className="h-3.5 w-3.5" />
            Reload pane
          </button>
        </div>
      </div>
    );
  }
}
