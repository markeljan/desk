import type { IngestFormat } from "@/lib/contracts";

/**
 * Client-side helpers for the universal drop-in uploader and the redacted
 * preview inspector. Pure functions, safe to call during render.
 */

export const ACCEPTED_EXTENSIONS = [".csv", ".json", ".md", ".txt", ".fix"] as const;
export const ACCEPT_ATTR = ACCEPTED_EXTENSIONS.join(",");
/** Generous for blotters, small enough to keep the demo pipeline instant. */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

export function fileExtension(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot).toLowerCase() : "";
}

export function isAcceptedFile(name: string): boolean {
  return (ACCEPTED_EXTENSIONS as readonly string[]).includes(fileExtension(name));
}

export const FORMAT_LABEL: Record<IngestFormat, string> = {
  csv: "CSV",
  json: "JSON",
  text: "TEXT",
  markdown: "MARKDOWN",
  fix: "FIX",
};

export const FORMAT_EXTENSION: Record<IngestFormat, string> = {
  csv: "csv",
  json: "json",
  text: "txt",
  markdown: "md",
  fix: "fix",
};

/** Best-effort format sniffing for pasted content. */
export function detectFormat(text: string): IngestFormat {
  const trimmed = text.trim();
  if (trimmed.length === 0) return "text";

  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      JSON.parse(trimmed);
      return "json";
    } catch {
      /* not valid JSON: fall through */
    }
  }

  // FIX tag=value stream: 8=FIX.4.4|9=...|35=8|... (SOH, pipe or caret delimited)
  if (/(^|[\u0001|^])8=FIXT?\.\d/.test(trimmed) || /(^|[\u0001|^])35=[0-9A-Za-z]{1,2}([\u0001|^]|$)/m.test(trimmed)) {
    return "fix";
  }

  const lines = trimmed.split(/\r?\n/).filter((line) => line.trim().length > 0);

  if (/^#{1,6}\s/m.test(trimmed) || /^\s*[-*]\s+\S/m.test(trimmed) || /\*\*[^*]+\*\*/.test(trimmed)) {
    return "markdown";
  }

  if (lines.length >= 2) {
    const headerCols = lines[0].split(",").length;
    if (headerCols >= 3 && lines.slice(1, 4).every((line) => Math.abs(line.split(",").length - headerCols) <= 1)) {
      return "csv";
    }
  }

  return "text";
}

/**
 * Matches the sanitizer's replacement tokens inside a redacted preview:
 * `[REDACTED_SSN]`, `[REDACTED_EMAIL]`, `[REDACTED_ACCOUNT]`, `[REDACTED_API_KEY]`
 * and `[NEUTRALIZED_PROMPT_INJECTION]`.
 */
const SANITIZER_TOKEN = /\[(REDACTED|NEUTRALIZED)[A-Z0-9_ :-]*\]/g;

export interface PreviewSegment {
  text: string;
  kind: "plain" | "redacted" | "neutralized";
}

/** Split a redacted preview into plain text and highlighted sanitizer tokens. */
export function splitSanitizedPreview(preview: string): PreviewSegment[] {
  const segments: PreviewSegment[] = [];
  let cursor = 0;
  for (const match of preview.matchAll(SANITIZER_TOKEN)) {
    const index = match.index ?? 0;
    if (index > cursor) segments.push({ text: preview.slice(cursor, index), kind: "plain" });
    segments.push({ text: match[0], kind: match[1] === "NEUTRALIZED" ? "neutralized" : "redacted" });
    cursor = index + match[0].length;
  }
  if (cursor < preview.length) segments.push({ text: preview.slice(cursor), kind: "plain" });
  return segments;
}

/** `ignore_previous_instructions` → `Ignore previous instructions`. */
export function humanizeFlag(flag: string): string {
  const spaced = flag.replace(/[_-]+/g, " ").trim();
  return spaced.length === 0 ? flag : spaced.charAt(0).toUpperCase() + spaced.slice(1);
}
