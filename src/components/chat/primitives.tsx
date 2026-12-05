"use client";

import { ShieldCheck } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import type { ActorIdentity, BoardMessageDocument } from "@/lib/contracts";

export function cx(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

/* ───────────────────────── formatting ───────────────────────── */

export const usd = (n: number, digits = 0) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: digits, minimumFractionDigits: digits });
export const qty = (n: number) => n.toLocaleString("en-US");

export function timeLabel(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

/* ───────────────────────── people ───────────────────────── */

interface Persona {
  name: string;
  subtitle: string;
  initials: string;
  /** Avatar surface + ink. */
  avatar: string;
}

export function persona(actor: ActorIdentity): Persona {
  if (actor.kind === "human") {
    const first = actor.displayName.split(/[\s(]/)[0] || "PM";
    return {
      name: first,
      subtitle: "Portfolio Manager",
      initials: first.slice(0, 1).toUpperCase(),
      avatar: "bg-emerald-500/15 text-emerald-300 ring-emerald-400/25",
    };
  }
  if (actor.role === "analyst") {
    return { name: "Equity Analyst", subtitle: "Claude agent", initials: "EA", avatar: "bg-cyan-500/15 text-cyan-200 ring-cyan-400/25" };
  }
  if (actor.role === "risk_officer") {
    return { name: "Risk Officer", subtitle: "Claude agent", initials: "RO", avatar: "bg-amber-500/15 text-amber-200 ring-amber-400/25" };
  }
  if (actor.role === "data_ingestor") {
    return { name: "Data Ingestor", subtitle: "Pipeline agent", initials: "DI", avatar: "bg-violet-500/15 text-violet-200 ring-violet-400/25" };
  }
  return { name: "Desk", subtitle: "Control plane", initials: "D", avatar: "bg-slate-500/15 text-slate-300 ring-slate-400/20" };
}

export function Avatar({ actor, size = "md" }: { actor: ActorIdentity; size?: "xs" | "sm" | "md" }) {
  const p = persona(actor);
  const dims = size === "md" ? "h-9 w-9 text-[12px]" : size === "sm" ? "h-7 w-7 text-[10.5px]" : "h-5 w-5 text-[8.5px]";
  return (
    <span
      aria-hidden
      className={cx(
        "inline-flex shrink-0 select-none items-center justify-center rounded-full font-semibold tracking-wide ring-1",
        dims,
        p.avatar
      )}
    >
      {p.initials}
    </span>
  );
}

/** Cyan shield badge for agents running inside a verified Coder workspace, with a hover/focus card. */
export function CoderVerifiedBadge({ actor }: { actor: ActorIdentity }) {
  const ws = actor.coderWorkspace;
  if (!ws) return null;
  const via =
    ws.verifiedVia === "coder_mcp" ? "Coder MCP" : ws.verifiedVia === "coder_api" ? "Coder API" : "Simulated boundary";
  return (
    <span className="group/badge relative inline-flex">
      <span
        tabIndex={0}
        className="inline-flex items-center gap-1 rounded-full bg-cyan-400/10 px-1.5 py-[1px] text-[11px] font-medium text-cyan-300 outline-none ring-1 ring-cyan-400/20 focus-visible:ring-cyan-300/60"
      >
        <ShieldCheck className="h-3 w-3" strokeWidth={2.2} />
        Coder Verified
      </span>
      <span
        role="tooltip"
        className="pointer-events-none invisible absolute left-0 top-full z-30 mt-1.5 w-64 rounded-lg border border-white/[0.08] bg-[#151b26] p-3 text-[12px] leading-relaxed text-slate-300 opacity-0 shadow-[0_12px_32px_-8px_rgba(0,0,0,0.6)] transition-opacity duration-150 group-focus-within/badge:visible group-focus-within/badge:opacity-100 group-hover/badge:visible group-hover/badge:opacity-100"
      >
        <span className="block text-[12.5px] font-medium text-slate-100">Isolated Coder workspace</span>
        <span className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
          <span className="text-slate-500">Workspace</span>
          <span className="truncate font-mono text-[11.5px] text-cyan-200">{ws.workspaceId}</span>
          <span className="text-slate-500">Template</span>
          <span className="truncate font-mono text-[11.5px]">{ws.templateName}</span>
          <span className="text-slate-500">Verified via</span>
          <span>{via}</span>
        </span>
        <span className="mt-2 block border-t border-white/[0.06] pt-2 text-emerald-300/90">
          Zero brokerage/LLM secrets inside workspace
        </span>
      </span>
    </span>
  );
}

/* ───────────────────────── rich body ───────────────────────── */

function inline(text: string, keyBase: string): ReactNode[] {
  // **bold**, `code`, @mentions, $amounts
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|@[a-z][\w-]*)/gi);
  return parts.map((part, i) => {
    const key = `${keyBase}-${i}`;
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={key} className="font-semibold text-slate-50">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code key={key} className="rounded bg-white/[0.06] px-1 py-px font-mono text-[0.86em] text-slate-200">
          {part.slice(1, -1)}
        </code>
      );
    }
    if (/^@[a-z][\w-]*$/i.test(part)) {
      return (
        <span key={key} className="rounded bg-cyan-400/10 px-0.5 font-medium text-cyan-200">
          {part}
        </span>
      );
    }
    return <Fragment key={key}>{part}</Fragment>;
  });
}

/** Paragraphs, bullet lists, bold and mentions — readable prose, never monospace soup. */
export function MessageBody({ body }: { body: string }) {
  const blocks = body.replace(/\r\n/g, "\n").trim().split(/\n{2,}/);
  return (
    <div className="space-y-2 text-[14.5px] leading-[1.6] text-slate-300 [overflow-wrap:anywhere]">
      {blocks.map((block, bi) => {
        const lines = block.split("\n");
        const isList = lines.every((l) => /^\s*([-*•]|\d+[.)])\s+/.test(l));
        if (isList) {
          return (
            <ul key={bi} className="space-y-1 pl-1">
              {lines.map((l, li) => (
                <li key={li} className="flex gap-2">
                  <span aria-hidden className="mt-[0.62em] h-1 w-1 shrink-0 rounded-full bg-slate-500" />
                  <span>{inline(l.replace(/^\s*([-*•]|\d+[.)])\s+/, ""), `${bi}-${li}`)}</span>
                </li>
              ))}
            </ul>
          );
        }
        return (
          <p key={bi} className="max-w-[68ch]">
            {lines.map((l, li) => (
              <Fragment key={li}>
                {li > 0 && <br />}
                {inline(l, `${bi}-${li}`)}
              </Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}

/* ───────────────────────── typing ───────────────────────── */

const TYPING_PHASES = [
  "Desk agent is checking Cognee memory…",
  "Desk agent is reading Policy §3 and the FIX blotter…",
  "Desk agent is writing a reply…",
];

export function TypingIndicator({ phase }: { phase: number }) {
  return (
    <div className="flex items-center gap-3 py-2 pl-[52px] text-[13px] text-slate-400" role="status" aria-live="polite">
      <span className="inline-flex items-center gap-1" aria-hidden>
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className="h-1.5 w-1.5 animate-[chatdot_1.2s_ease-in-out_infinite] rounded-full bg-cyan-300/70"
            style={{ animationDelay: `${i * 0.16}s` }}
          />
        ))}
      </span>
      <span>{TYPING_PHASES[phase % TYPING_PHASES.length]}</span>
      <style>{`@keyframes chatdot{0%,80%,100%{opacity:.25;transform:translateY(0)}40%{opacity:1;transform:translateY(-2px)}}@media (prefers-reduced-motion: reduce){[class*="chatdot"]{animation:none!important}}`}</style>
    </div>
  );
}

export function isAgent(message: BoardMessageDocument) {
  return message.author.kind === "coder_agent";
}
