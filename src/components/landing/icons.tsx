import type { SVGProps } from "react";

/**
 * One icon voice for landing + onboarding: 16px grid, 1.5 stroke, round joins.
 * Every icon is decorative by default; callers label the control, not the glyph.
 */
type IconProps = SVGProps<SVGSVGElement>;

function Base({ children, ...props }: IconProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      {children}
    </svg>
  );
}

export function ArrowRightIcon(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M3 8h10M9 4l4 4-4 4" />
    </Base>
  );
}

export function CheckIcon(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M3.5 8.5l3 3 6-7" />
    </Base>
  );
}

export function LockIcon(props: IconProps) {
  return (
    <Base {...props}>
      <rect x="3.5" y="7" width="9" height="6.5" rx="1.5" />
      <path d="M5.5 7V5.25a2.5 2.5 0 015 0V7" />
    </Base>
  );
}

export function UploadIcon(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M8 10.5v-7M5 6l3-3 3 3M3 12.5h10" />
    </Base>
  );
}

export function BlockIcon(props: IconProps) {
  return (
    <Base {...props}>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M4.2 11.8l7.6-7.6" />
    </Base>
  );
}

export function AlertIcon(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M8 2.5l6 10.5H2L8 2.5zM8 6.5v3M8 11.25v.01" />
    </Base>
  );
}

export function RefreshIcon(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M13 8a5 5 0 11-1.6-3.66M13 2.5v2.5h-2.5" />
    </Base>
  );
}

export function BlotterIcon(props: IconProps) {
  return (
    <Base {...props}>
      <rect x="2.5" y="3" width="11" height="10" rx="1.5" />
      <path d="M2.5 6.5h11M6.5 6.5V13" />
    </Base>
  );
}

export function PolicyIcon(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M8 2l5 2v3.6c0 3-2.1 5.3-5 6.4-2.9-1.1-5-3.4-5-6.4V4l5-2z" />
      <path d="M6 8l1.5 1.5L10.2 6.5" />
    </Base>
  );
}

export function WireIcon(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M1.5 8h3l1.5-4 3 8 1.5-4h4" />
    </Base>
  );
}

export function GlobeIcon(props: IconProps) {
  return (
    <Base {...props}>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M2.5 8h11M8 2.5c1.8 1.6 2.6 3.4 2.6 5.5S9.8 11.9 8 13.5C6.2 11.9 5.4 10.1 5.4 8S6.2 4.1 8 2.5z" />
    </Base>
  );
}

export function Spinner({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      width="16"
      height="16"
      fill="none"
      aria-hidden="true"
      focusable="false"
      className={`animate-spin ${className}`}
    >
      <circle cx="8" cy="8" r="5.5" stroke="currentColor" strokeOpacity="0.25" strokeWidth="1.5" />
      <path d="M13.5 8A5.5 5.5 0 008 2.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

/** Desk mark: obsidian tile, emerald "D", cyan live dot. Mirrors the favicon. */
export function DeskMark({ size = 26 }: { size?: number }) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden="true" focusable="false">
      <rect x="0.5" y="0.5" width="31" height="31" rx="7.5" fill="#0d1117" stroke="#27272a" />
      <path
        d="M9 8h7.2c4.6 0 7.8 3.2 7.8 8s-3.2 8-7.8 8H9z"
        fill="none"
        stroke="#10b981"
        strokeWidth="2.6"
        strokeLinejoin="round"
      />
      <circle cx="25" cy="7" r="2.6" fill="#06b6d4" />
    </svg>
  );
}
