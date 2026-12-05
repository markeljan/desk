"use client";

import {
  AlertTriangle,
  BookOpenText,
  Bot,
  Check,
  Copy,
  Cpu,
  Database,
  Globe,
  LineChart,
  Loader2,
  Lock,
  Network,
  ScrollText,
  ShieldCheck,
  Sparkles,
  UserCheck,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type {
  ActorIdentity,
  BoardCitationType,
  CoderWorkspaceProof,
  FinancialEventType,
  PolicyCheck,
  SponsorStatusState,
} from "@/lib/contracts";
import { EVENT_TYPE_LABEL, policyRuleTitle, policyShortLabel, shortHash, verifiedViaLabel } from "./format";

/* ───────────────────────────── class helpers ───────────────────────────── */

export type ClassValue = string | false | null | undefined;

/** Join truthy class names. */
export function cn(...values: ClassValue[]): string {
  return values.filter(Boolean).join(" ");
}

/**
 * Semantic tones.
 *   emerald → LIVE / PASSED / FILLED / VERIFIED
 *   amber   → FALLBACK / ENHANCED RISK SCRUTINY / DELIBERATED
 *   cyan    → Cognee graph + Coder verified
 *   rose    → REJECTED / PII + injection alerts / drawdown warnings
 *   zinc    → neutral metadata
 *   bright  → Human PM (high-contrast neutral)
 */
export type Tone = "emerald" | "amber" | "cyan" | "rose" | "zinc" | "bright";

export const TONE_TEXT: Record<Tone, string> = {
  emerald: "text-emerald-400",
  amber: "text-amber-400",
  cyan: "text-cyan-400",
  rose: "text-rose-400",
  zinc: "text-zinc-400",
  bright: "text-zinc-100",
};

/** Tinted surface: border + background + text. Used by badges, chips and callouts. */
export const TONE_SOFT: Record<Tone, string> = {
  emerald: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
  amber: "border-amber-500/30 bg-amber-500/10 text-amber-300",
  cyan: "border-cyan-500/30 bg-cyan-500/10 text-cyan-300",
  rose: "border-rose-500/35 bg-rose-500/10 text-rose-300",
  zinc: "border-zinc-700/80 bg-zinc-800/40 text-zinc-300",
  bright: "border-zinc-500/60 bg-zinc-100/10 text-zinc-50",
};

export const TONE_SOFT_HOVER: Record<Tone, string> = {
  emerald: "hover:border-emerald-400/60 hover:bg-emerald-500/20",
  amber: "hover:border-amber-400/60 hover:bg-amber-500/20",
  cyan: "hover:border-cyan-400/60 hover:bg-cyan-500/20",
  rose: "hover:border-rose-400/60 hover:bg-rose-500/20",
  zinc: "hover:border-zinc-600 hover:bg-zinc-800/80 hover:text-zinc-100",
  bright: "hover:border-zinc-400 hover:bg-zinc-100/20",
};

export const TONE_DOT: Record<Tone, string> = {
  emerald: "bg-emerald-500",
  amber: "bg-amber-500",
  cyan: "bg-cyan-500",
  rose: "bg-rose-500",
  zinc: "bg-zinc-500",
  bright: "bg-zinc-100",
};

export const TONE_BORDER: Record<Tone, string> = {
  emerald: "border-emerald-500/40",
  amber: "border-amber-500/40",
  cyan: "border-cyan-500/40",
  rose: "border-rose-500/40",
  zinc: "border-zinc-800/80",
  bright: "border-zinc-500/60",
};

/** Hex values for inline SVG strokes/fills (memory graph, sparklines). */
export const TONE_HEX: Record<Tone, string> = {
  emerald: "#10b981",
  amber: "#f59e0b",
  cyan: "#06b6d4",
  rose: "#f43f5e",
  zinc: "#71717a",
  bright: "#f4f4f5",
};

/** Surfaces. */
export const SURFACE_PANEL = "border border-zinc-800/80 bg-[#0d1117]";
export const SURFACE_CARD = "rounded-md border border-zinc-800/80 bg-[#151b23]";
export const SURFACE_INSET = "rounded border border-zinc-800/80 bg-[#07090d]";
export const INPUT_BASE =
  "w-full rounded border border-zinc-800/80 bg-[#07090d] px-2.5 text-[12.5px] text-zinc-100 placeholder:text-zinc-600 transition-colors hover:border-zinc-700 focus:border-cyan-500/60 focus:outline-none focus:ring-1 focus:ring-cyan-500/30 disabled:cursor-not-allowed disabled:opacity-50";

/* ───────────────────────────── semantic mappings ───────────────────────────── */

export function sponsorTone(state: SponsorStatusState | undefined | null): Tone {
  switch (state) {
    case "live":
      return "emerald";
    case "fallback":
    case "simulated":
      return "amber";
    case "error":
      return "rose";
    default:
      return "zinc";
  }
}

export const LIFECYCLE_TONE: Record<FinancialEventType, Tone> = {
  PROPOSED: "cyan",
  DELIBERATED: "amber",
  APPROVED: "emerald",
  EXECUTED: "emerald",
  REJECTED: "rose",
  EXECUTION_FAILED: "rose",
};

export const CITATION_TONE: Record<BoardCitationType, Tone> = {
  cognee_memory: "cyan",
  policy_rule: "amber",
  data_drop: "zinc",
  signal: "emerald",
  you_web: "zinc",
};

export const CITATION_ICON: Record<BoardCitationType, LucideIcon> = {
  cognee_memory: Network,
  policy_rule: ScrollText,
  data_drop: Database,
  signal: Sparkles,
  you_web: Globe,
};

/* ───────────────────────────── atoms ───────────────────────────── */

export function Spinner({ className }: { className?: string }) {
  return <Loader2 aria-hidden className={cn("h-3.5 w-3.5 shrink-0 animate-spin", className)} />;
}

/** Monospace tabular numerals. Wrap every price, quantity, %, latency and digest. */
export function Num({ children, className, title }: { children: React.ReactNode; className?: string; title?: string }) {
  return (
    <span className={cn("desk-num", className)} title={title}>
      {children}
    </span>
  );
}

export function StatusDot({
  tone,
  pulse = false,
  className,
}: {
  tone: Tone;
  pulse?: boolean;
  className?: string;
}) {
  return (
    <span aria-hidden className={cn("relative inline-flex h-1.5 w-1.5 shrink-0", className)}>
      {pulse ? (
        <span className={cn("desk-animate-ping absolute inset-0 rounded-full", TONE_DOT[tone])} />
      ) : null}
      <span className={cn("relative inline-flex h-1.5 w-1.5 rounded-full", TONE_DOT[tone])} />
    </span>
  );
}

export interface BadgeProps {
  tone?: Tone;
  icon?: LucideIcon;
  /** Leading status dot instead of an icon. */
  dot?: boolean;
  pulse?: boolean;
  /** Render the label in monospace (ids, hashes, rule codes). */
  mono?: boolean;
  /** Keep original casing instead of the default uppercase micro style. */
  plain?: boolean;
  title?: string;
  className?: string;
  children: React.ReactNode;
}

/** Small hairline status badge. Default style: 10px uppercase, tracked. */
export function Badge({
  tone = "zinc",
  icon: Icon,
  dot = false,
  pulse = false,
  mono = false,
  plain = false,
  title,
  className,
  children,
}: BadgeProps) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex h-[18px] max-w-full shrink-0 items-center gap-1 whitespace-nowrap rounded-[4px] border px-1.5 text-[10px] font-semibold leading-none",
        plain ? "" : "uppercase tracking-[0.06em]",
        mono ? "desk-num font-medium tracking-normal" : "",
        TONE_SOFT[tone],
        className
      )}
    >
      {dot ? <StatusDot tone={tone} pulse={pulse} /> : null}
      {Icon ? <Icon aria-hidden className="h-3 w-3 shrink-0" strokeWidth={2.2} /> : null}
      <span className="truncate">{children}</span>
    </span>
  );
}

export type ButtonVariant = "primary" | "danger" | "cyan" | "amber" | "outline" | "ghost";
export type ButtonSize = "xs" | "sm" | "md" | "lg";

const BUTTON_VARIANT: Record<ButtonVariant, string> = {
  primary:
    "border border-emerald-400/70 bg-emerald-500 text-emerald-950 shadow-[0_0_0_1px_rgb(16_185_129/0.25),0_8px_24px_-10px_rgb(16_185_129/0.7)] hover:bg-emerald-400 active:bg-emerald-500",
  danger: "border border-rose-500/45 bg-rose-500/10 text-rose-300 hover:border-rose-400/70 hover:bg-rose-500/20",
  cyan: "border border-cyan-500/45 bg-cyan-500/10 text-cyan-200 hover:border-cyan-400/70 hover:bg-cyan-500/20",
  amber: "border border-amber-500/45 bg-amber-500/10 text-amber-200 hover:border-amber-400/70 hover:bg-amber-500/20",
  outline:
    "border border-zinc-700/80 bg-[#151b23] text-zinc-200 hover:border-zinc-600 hover:bg-zinc-800/80 hover:text-zinc-50",
  ghost: "border border-transparent text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-100",
};

const BUTTON_SIZE: Record<ButtonSize, string> = {
  xs: "h-6 gap-1 rounded px-2 text-[11px]",
  sm: "h-7 gap-1.5 rounded px-2.5 text-[12px]",
  md: "h-8 gap-1.5 rounded-md px-3 text-[12.5px]",
  lg: "h-9 gap-2 rounded-md px-4 text-[13px]",
};

export interface ButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Shows a spinner in place of the icon and disables the button. */
  loading?: boolean;
  icon?: LucideIcon;
  iconRight?: LucideIcon;
  children?: React.ReactNode;
}

export function Button({
  variant = "outline",
  size = "sm",
  loading = false,
  icon: Icon,
  iconRight: IconRight,
  className,
  disabled,
  children,
  type,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type ?? "button"}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        "inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap font-semibold leading-none transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50",
        BUTTON_VARIANT[variant],
        BUTTON_SIZE[size],
        className
      )}
      {...rest}
    >
      {loading ? <Spinner /> : Icon ? <Icon aria-hidden className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} /> : null}
      {children}
      {IconRight && !loading ? <IconRight aria-hidden className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} /> : null}
    </button>
  );
}

export interface ChipProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  tone?: Tone;
  icon?: LucideIcon;
  active?: boolean;
  mono?: boolean;
  children: React.ReactNode;
}

/** Clickable pill: preset queries, citation chips, ticker filters. */
export function Chip({ tone = "zinc", icon: Icon, active = false, mono = false, className, children, type, ...rest }: ChipProps) {
  return (
    <button
      type={type ?? "button"}
      aria-pressed={active || undefined}
      className={cn(
        "inline-flex h-6 max-w-full shrink-0 items-center gap-1 rounded-full border px-2 text-[11px] font-medium leading-none transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50",
        mono ? "desk-num" : "",
        TONE_SOFT[tone],
        TONE_SOFT_HOVER[tone],
        active ? "ring-1 ring-inset ring-current" : "",
        className
      )}
      {...rest}
    >
      {Icon ? <Icon aria-hidden className="h-3 w-3 shrink-0" strokeWidth={2.2} /> : null}
      <span className="truncate">{children}</span>
    </button>
  );
}

/**
 * CSS-only hover/focus tooltip. Uses `display: none` while hidden so it can
 * never widen a scroll container.
 */
export function Tooltip({
  content,
  children,
  side = "bottom",
  align = "center",
  className,
}: {
  content: React.ReactNode;
  children: React.ReactNode;
  side?: "top" | "bottom";
  align?: "start" | "center" | "end";
  className?: string;
}) {
  return (
    <span className={cn("group/tt relative inline-flex", className)}>
      {children}
      <span
        role="tooltip"
        className={cn(
          "desk-animate-fade-in pointer-events-none absolute z-50 hidden w-max max-w-[300px] whitespace-normal rounded-md border border-zinc-700/80 bg-[#0a0d12] px-2.5 py-1.5 text-left text-[11px] font-normal normal-case leading-4 tracking-normal text-zinc-300 shadow-xl shadow-black/70 group-focus-within/tt:block group-hover/tt:block",
          side === "bottom" ? "top-full mt-1.5" : "bottom-full mb-1.5",
          align === "center" ? "left-1/2 -translate-x-1/2" : align === "start" ? "left-0" : "right-0"
        )}
      >
        {content}
      </span>
    </span>
  );
}

/** Copies text; never throws when the Clipboard API is unavailable. */
export function useCopy(resetMs = 1400): { copied: boolean; copy: (text: string) => void } {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );

  const copy = useCallback(
    (text: string) => {
      const done = () => {
        setCopied(true);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), resetMs);
      };
      try {
        if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
          navigator.clipboard.writeText(text).then(done, () => undefined);
        }
      } catch {
        /* clipboard blocked: silently ignore */
      }
    },
    [resetMs]
  );

  return { copied, copy };
}

export function CopyButton({
  text,
  label = "Copy",
  className,
  showLabel = false,
}: {
  text: string;
  label?: string;
  className?: string;
  showLabel?: boolean;
}) {
  const { copied, copy } = useCopy();
  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        copy(text);
      }}
      title={copied ? "Copied" : label}
      aria-label={label}
      className={cn(
        "inline-flex h-6 shrink-0 items-center gap-1 rounded border border-transparent px-1.5 text-[11px] font-medium text-zinc-500 transition-colors hover:border-zinc-700/80 hover:bg-zinc-800/60 hover:text-zinc-200",
        copied ? "text-emerald-400 hover:text-emerald-400" : "",
        className
      )}
    >
      {copied ? <Check aria-hidden className="h-3 w-3" strokeWidth={2.4} /> : <Copy aria-hidden className="h-3 w-3" />}
      {showLabel ? <span>{copied ? "Copied" : label}</span> : null}
    </button>
  );
}

/** Shortened SHA-256 digest in monospace; full value on hover, click to copy. */
export function HashText({
  value,
  head = 8,
  tail = 6,
  tone = "zinc",
  className,
  copyable = true,
}: {
  value: string | null | undefined;
  head?: number;
  tail?: number;
  tone?: Tone;
  className?: string;
  copyable?: boolean;
}) {
  const { copied, copy } = useCopy();
  const full = typeof value === "string" ? value : "";
  const label = shortHash(full, head, tail);
  if (!copyable || full.length === 0) {
    return (
      <span title={full || undefined} className={cn("desk-num text-[11px]", TONE_TEXT[tone], className)}>
        {label}
      </span>
    );
  }
  return (
    <button
      type="button"
      title={copied ? "Copied" : `${full}\nClick to copy`}
      onClick={(event) => {
        event.stopPropagation();
        copy(full);
      }}
      className={cn(
        "desk-num inline-flex items-center gap-1 rounded px-0.5 text-[11px] transition-colors hover:bg-zinc-800/70",
        copied ? "text-emerald-400" : TONE_TEXT[tone],
        className
      )}
    >
      {label}
      {copied ? <Check aria-hidden className="h-3 w-3" strokeWidth={2.4} /> : null}
    </button>
  );
}

/** Numbered section header used down the left pipeline pane and on the board. */
export function SectionHeader({
  index,
  title,
  subtitle,
  icon: Icon,
  tone = "zinc",
  right,
  className,
}: {
  index?: string;
  title: string;
  subtitle?: React.ReactNode;
  icon?: LucideIcon;
  tone?: Tone;
  right?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex min-w-0 items-center justify-between gap-3", className)}>
      <div className="flex min-w-0 items-center gap-2">
        {index ? <span className="desk-num text-[10px] font-medium text-zinc-600">{index}</span> : null}
        {Icon ? <Icon aria-hidden className={cn("h-3.5 w-3.5 shrink-0", TONE_TEXT[tone])} strokeWidth={2.2} /> : null}
        <h2 className="shrink-0 text-[11px] font-semibold uppercase tracking-[0.1em] text-zinc-200">{title}</h2>
        {subtitle ? <span className="min-w-0 truncate text-[11px] text-zinc-500">{subtitle}</span> : null}
      </div>
      {right ? <div className="flex shrink-0 items-center gap-1.5">{right}</div> : null}
    </div>
  );
}

/** Label / value pair for order grids, receipts and ledger entries. */
export function Field({
  label,
  children,
  className,
  align = "left",
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
  align?: "left" | "right";
}) {
  return (
    <div className={cn("min-w-0", align === "right" ? "text-right" : "", className)}>
      <div className="desk-label truncate">{label}</div>
      <div className="mt-0.5 min-w-0 truncate text-[13px] font-medium leading-5 text-zinc-100">{children}</div>
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("desk-skeleton", className)} />;
}

/** Thin indeterminate progress rail for in-flight work (queries, agent runs). */
export function ProgressRail({ tone = "cyan", className }: { tone?: Tone; className?: string }) {
  return (
    <div aria-hidden className={cn("relative h-px w-full overflow-hidden bg-zinc-800/80", className)}>
      <div className={cn("desk-animate-progress absolute inset-y-0 left-0 w-1/3", TONE_DOT[tone])} />
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  hint,
  action,
  className,
}: {
  icon?: LucideIcon;
  title: string;
  hint?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "desk-grid-bg flex flex-col items-center justify-center gap-1.5 rounded-md border border-dashed border-zinc-800/80 px-4 py-6 text-center",
        className
      )}
    >
      {Icon ? <Icon aria-hidden className="h-4 w-4 text-zinc-600" strokeWidth={1.8} /> : null}
      <div className="text-[12px] font-medium text-zinc-300">{title}</div>
      {hint ? <div className="max-w-[420px] text-[11.5px] leading-4 text-zinc-500">{hint}</div> : null}
      {action ? <div className="mt-1.5">{action}</div> : null}
    </div>
  );
}

/** Quiet inline notice for an endpoint that is failing while polling retries. */
export function InlineError({ message, className }: { message: string; className?: string }) {
  return (
    <div
      role="status"
      className={cn(
        "flex items-start gap-1.5 rounded border border-amber-500/25 bg-amber-500/[0.06] px-2 py-1.5 text-[11.5px] leading-4 text-amber-200/90",
        className
      )}
    >
      <AlertTriangle aria-hidden className="mt-px h-3 w-3 shrink-0 text-amber-400" />
      <span className="min-w-0 break-words">{message}</span>
    </div>
  );
}

/* ───────────────────────────── identity ───────────────────────────── */

function actorIcon(actor: ActorIdentity): LucideIcon {
  if (actor.kind === "human") return UserRound;
  if (actor.kind === "system") return Cpu;
  if (actor.role === "risk_officer") return ShieldCheck;
  if (actor.role === "analyst") return LineChart;
  if (actor.role === "data_ingestor") return BookOpenText;
  return Bot;
}

export function actorTone(actor: ActorIdentity): Tone {
  if (actor.kind === "human") return "bright";
  if (actor.kind === "coder_agent") return "cyan";
  return "zinc";
}

export const ROLE_LABEL: Record<ActorIdentity["role"], string> = {
  pm: "Portfolio Manager",
  analyst: "Equity Analyst",
  risk_officer: "Risk & Compliance",
  execution_desk: "Execution Desk",
  data_ingestor: "Data Ingestor",
};

/** Square role avatar. Cyan ring = Coder agent, bright = human, zinc = system. */
export function ActorAvatar({
  actor,
  size = "md",
  className,
}: {
  actor: ActorIdentity;
  size?: "sm" | "md";
  className?: string;
}) {
  const Icon = actorIcon(actor);
  const tone = actorTone(actor);
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-md border",
        size === "md" ? "h-7 w-7" : "h-5 w-5 rounded",
        TONE_SOFT[tone],
        className
      )}
    >
      <Icon className={size === "md" ? "h-3.5 w-3.5" : "h-3 w-3"} strokeWidth={2.1} />
    </span>
  );
}

/**
 * Cyan "Coder Verified Workspace" badge: workspace id + secrets-isolated lock.
 * Rendered on every `coder_agent` message, ticket author and ledger actor.
 */
export function CoderVerifiedBadge({
  proof,
  compact = false,
  className,
}: {
  proof: CoderWorkspaceProof;
  /** Compact drops the "Coder Verified Workspace" caption and keeps id + lock. */
  compact?: boolean;
  className?: string;
}) {
  const simulated = proof.verifiedVia === "simulated_boundary";
  return (
    <Tooltip
      align="start"
      content={
        <span className="block space-y-0.5">
          <span className="block font-semibold text-cyan-300">Coder Verified Workspace</span>
          <span className="block">
            Workspace <span className="desk-num text-zinc-100">{proof.workspaceId}</span>
          </span>
          <span className="block">
            Template <span className="desk-num text-zinc-100">{proof.templateName}</span>
          </span>
          <span className="block">Verified via {verifiedViaLabel(proof.verifiedVia)}</span>
          <span className="block text-zinc-400">
            Secrets isolated: no brokerage credentials or LLM keys exist inside this workspace.
          </span>
        </span>
      }
    >
      <span
        className={cn(
          "inline-flex h-[18px] shrink-0 items-center gap-1 whitespace-nowrap rounded-[4px] border border-cyan-500/35 bg-cyan-500/10 pl-1.5 pr-1 text-[10px] font-semibold leading-none text-cyan-300",
          className
        )}
      >
        <ShieldCheck aria-hidden className="h-3 w-3 shrink-0" strokeWidth={2.2} />
        {compact ? null : <span className="uppercase tracking-[0.06em]">Coder Verified Workspace</span>}
        <span className="desk-num font-medium text-cyan-200/90">
          {proof.workspaceId.length > 20 ? `${proof.workspaceId.slice(0, 8)}…` : proof.workspaceId}
        </span>
        {simulated ? <span className="font-medium normal-case text-amber-300/90">· simulated</span> : null}
        <span className="ml-0.5 inline-flex h-3.5 items-center gap-0.5 rounded-[3px] bg-cyan-500/15 px-1 text-[9px] uppercase tracking-[0.05em] text-cyan-200">
          <Lock aria-hidden className="h-2.5 w-2.5" strokeWidth={2.4} />
          Secrets Isolated
        </span>
      </span>
    </Tooltip>
  );
}

export function HumanPmBadge({ className }: { className?: string }) {
  return (
    <Badge tone="bright" icon={UserCheck} className={className} title="Authenticated human Portfolio Manager (kind: human, role: pm)">
      Human PM
    </Badge>
  );
}

/** Picks the right identity proof badge for any actor. */
export function ActorProofBadge({
  actor,
  compact = false,
  className,
}: {
  actor: ActorIdentity;
  compact?: boolean;
  className?: string;
}) {
  if (actor.kind === "coder_agent" && actor.coderWorkspace) {
    return <CoderVerifiedBadge proof={actor.coderWorkspace} compact={compact} className={className} />;
  }
  if (actor.kind === "coder_agent") {
    return (
      <Badge tone="cyan" icon={Bot} className={className}>
        Coder Agent
      </Badge>
    );
  }
  if (actor.kind === "human") {
    return actor.role === "pm" ? (
      <HumanPmBadge className={className} />
    ) : (
      <Badge tone="bright" icon={UserRound} className={className}>
        Human
      </Badge>
    );
  }
  return (
    <Badge tone="zinc" icon={Cpu} className={className}>
      Control Plane
    </Badge>
  );
}

/* ───────────────────────────── ledger atoms ───────────────────────────── */

export function LifecycleBadge({
  status,
  className,
  pulse = false,
}: {
  status: FinancialEventType;
  className?: string;
  pulse?: boolean;
}) {
  return (
    <Badge tone={LIFECYCLE_TONE[status]} dot pulse={pulse} className={className}>
      {EVENT_TYPE_LABEL[status]}
    </Badge>
  );
}

/** `POLICY-3.2 ✓` — emerald when passed, amber when the rule needs PM attention. */
export function PolicyCheckBadge({ check, className }: { check: PolicyCheck; className?: string }) {
  const tone: Tone = check.passed ? "emerald" : "amber";
  const title = policyRuleTitle(check.ruleId);
  return (
    <Tooltip
      align="start"
      content={
        <span className="block space-y-0.5">
          <span className={cn("block font-semibold", check.passed ? "text-emerald-300" : "text-amber-300")}>
            {check.ruleId} · {check.passed ? "PASSED" : "NEEDS REVIEW"}
          </span>
          {check.detail ? <span className="block">{check.detail}</span> : null}
        </span>
      }
    >
      <span
        className={cn(
          "inline-flex h-[18px] shrink-0 items-center gap-1 whitespace-nowrap rounded-[4px] border px-1.5 text-[10px] font-semibold leading-none",
          TONE_SOFT[tone],
          className
        )}
      >
        {check.passed ? (
          <Check aria-hidden className="h-3 w-3" strokeWidth={2.6} />
        ) : (
          <AlertTriangle aria-hidden className="h-3 w-3" strokeWidth={2.2} />
        )}
        <span className="desk-num font-medium">{policyShortLabel(check.ruleId)}</span>
        {title ? <span className="max-w-[150px] truncate font-medium normal-case opacity-80">{title}</span> : null}
      </span>
    </Tooltip>
  );
}
