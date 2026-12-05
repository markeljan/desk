"use client";

import { ArrowUp } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cx } from "./primitives";

interface Props {
  placeholder: string;
  chips: string[];
  disabled?: boolean;
  busy?: boolean;
  onSend: (text: string) => void;
  autoFocusKey?: string;
}

/** Slack-style composer: starter chips, auto-growing textarea, Enter to send, Shift+Enter for a new line. */
export function Composer({ placeholder, chips, disabled, busy, onSend, autoFocusKey }: Props) {
  const [value, setValue] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (autoFocusKey) ref.current?.focus();
  }, [autoFocusKey]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [value]);

  const send = (text: string) => {
    const t = text.trim();
    if (!t || disabled) return;
    onSend(t);
    setValue("");
  };

  return (
    <div>
      {chips.length > 0 && (
        <div className="mb-2 flex gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none]">
          {chips.map((chip) => (
            <button
              key={chip}
              type="button"
              disabled={disabled}
              onClick={() => send(chip)}
              className="shrink-0 rounded-full border border-white/[0.08] bg-white/[0.02] px-3 py-1 text-[12.5px] text-slate-300 transition-colors hover:border-cyan-400/25 hover:bg-cyan-400/[0.06] hover:text-cyan-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/50 disabled:opacity-40"
            >
              {chip}
            </button>
          ))}
        </div>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(value);
        }}
        className="flex items-end gap-2 rounded-xl border border-white/[0.1] bg-[#151b26] p-1.5 pl-3.5 transition-colors focus-within:border-cyan-400/35 focus-within:shadow-[0_0_0_3px_rgba(34,211,238,0.07)]"
      >
        <textarea
          ref={ref}
          rows={1}
          value={value}
          placeholder={placeholder}
          aria-label={placeholder}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send(value);
            }
          }}
          className="max-h-[180px] min-h-[36px] flex-1 resize-none bg-transparent py-2 text-[14.5px] leading-[1.5] text-slate-100 caret-cyan-300 outline-none placeholder:text-slate-500"
        />
        <button
          type="submit"
          aria-label="Send message"
          disabled={disabled || value.trim().length === 0}
          className={cx(
            "mb-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/60",
            value.trim() && !disabled ? "bg-cyan-400 text-cyan-950 hover:bg-cyan-300" : "bg-white/[0.05] text-slate-500"
          )}
        >
          <ArrowUp className={cx("h-4 w-4", busy && "animate-pulse")} strokeWidth={2.5} />
        </button>
      </form>
      <p className="mt-1.5 hidden px-1 text-[11.5px] text-slate-500 sm:block">
        <kbd className="font-sans text-slate-400">Enter</kbd> to send · <kbd className="font-sans text-slate-400">Shift + Enter</kbd> for a new line · mention <span className="text-slate-400">@analyst</span> or <span className="text-slate-400">@risk</span> to pick an agent
      </p>
    </div>
  );
}
