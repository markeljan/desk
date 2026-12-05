"use client";

import { AlertTriangle, CheckCircle2, Info, X, XCircle, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ToastInput, ToastItem, ToastTone, ToastViewportProps } from "./types";
import { cn } from "./ui";

const MAX_VISIBLE = 4;

const DEFAULT_DURATION: Record<ToastTone, number> = {
  success: 4500,
  info: 4500,
  warning: 7000,
  error: 7500,
};

/** Toast queue with auto-dismiss. Timers are cleaned up on unmount. */
export function useToasts(): {
  toasts: ToastItem[];
  notify: (input: ToastInput) => void;
  dismiss: (id: number) => void;
} {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(1);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: number) => {
    const timer = timers.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
    setToasts((prev) => prev.filter((toast) => toast.id !== id));
  }, []);

  const notify = useCallback(
    (input: ToastInput) => {
      const id = nextId.current++;
      setToasts((prev) => {
        const next = [...prev, { ...input, id }];
        // Drop the oldest toasts (and their timers) beyond the visible cap.
        const overflow = next.slice(0, Math.max(0, next.length - MAX_VISIBLE));
        for (const toast of overflow) {
          const timer = timers.current.get(toast.id);
          if (timer) {
            clearTimeout(timer);
            timers.current.delete(toast.id);
          }
        }
        return next.slice(-MAX_VISIBLE);
      });
      timers.current.set(
        id,
        setTimeout(() => dismiss(id), input.durationMs ?? DEFAULT_DURATION[input.tone])
      );
    },
    [dismiss]
  );

  useEffect(() => {
    const active = timers.current;
    return () => {
      for (const timer of active.values()) clearTimeout(timer);
      active.clear();
    };
  }, []);

  return { toasts, notify, dismiss };
}

const TOAST_STYLE: Record<ToastTone, { icon: LucideIcon; accent: string; iconClass: string }> = {
  success: { icon: CheckCircle2, accent: "border-l-emerald-500", iconClass: "text-emerald-400" },
  info: { icon: Info, accent: "border-l-cyan-500", iconClass: "text-cyan-400" },
  warning: { icon: AlertTriangle, accent: "border-l-amber-500", iconClass: "text-amber-400" },
  error: { icon: XCircle, accent: "border-l-rose-500", iconClass: "text-rose-400" },
};

/**
 * Stacks at the bottom-left of the board pane, just above the composer: clear of the
 * connector grid, the signal CTA, the approval gate and the ledger button.
 */
export function ToastViewport({ toasts, onDismiss, dock = "board" }: ToastViewportProps) {
  return (
    <div
      aria-live="polite"
      aria-relevant="additions"
      className={cn(
        "pointer-events-none fixed left-4 z-[60] flex w-[380px] max-w-[calc(100vw-2rem)] flex-col gap-2",
        dock === "left" ? "bottom-4" : "bottom-[68px] lg:left-[calc(43%+12px)]"
      )}
    >
      {toasts.map((toast) => {
        const style = TOAST_STYLE[toast.tone];
        const Icon = style.icon;
        return (
          <div
            key={toast.id}
            role={toast.tone === "error" ? "alert" : "status"}
            className={cn(
              "desk-animate-toast pointer-events-auto flex items-start gap-2.5 rounded-md border border-l-2 border-zinc-700/80 bg-[#151b23] px-3 py-2.5 shadow-2xl shadow-black/70",
              style.accent
            )}
          >
            <Icon aria-hidden className={cn("mt-px h-4 w-4 shrink-0", style.iconClass)} strokeWidth={2.2} />
            <div className="min-w-0 flex-1">
              <div className="break-words text-[12.5px] font-semibold leading-4 text-zinc-50">{toast.title}</div>
              {toast.detail ? (
                <div className="mt-0.5 break-words text-[11.5px] leading-4 text-zinc-400">{toast.detail}</div>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label="Dismiss notification"
              className="-mr-1 -mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-200"
            >
              <X aria-hidden className="h-3 w-3" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
