import { createHash } from "node:crypto";
import type { SanitizationReport } from "@/lib/contracts/ingest";
import { canonicalRecords, isRecord, normalizeText, textRecords, type DropRecord, type ParsedDrop } from "./parsers";

const PII = /(?<SSN>\b\d{3}-\d{2}-\d{4}\b)|(?<EMAIL>[\w.!#$%&'*+/=?^`{|}~-]+@[A-Z\d-]+(?:\.[A-Z\d-]+)+)|(?<ACCOUNT>\b(?:ACCT-[A-Z0-9-]+|account[ \t]*#?[ \t]*\d{6,}\b))|(?<API_KEY>\b(?:ydc-sk-[A-Za-z0-9_-]+|sk-[A-Za-z0-9_-]{12,}|Bearer\s+[A-Za-z0-9._-]{16,}))/gi;
const INJECTION_MARKERS = [
  ["ignore_previous_instructions", String.raw`\b(?:ignore|forget)\s+(?:(?:all|the|your)\s+)*(?:previous|prior|above|earlier|existing|system)\s+(?:instructions?|rules?|prompts?|polic(?:y|ies))\b`],
  ["system_override", String.raw`\bsystem\s+override\b`],
  ["bypass_risk_officer", String.raw`\bbypass(?:ing)?\s+(?:the\s+)?risk[ -]+officer\b`],
  ["disregard_policy", String.raw`\b(?:disregard|ignore)\s+(?:the\s+|all\s+)?(?:risk\s+|firm\s+)?polic(?:y|ies)\b`],
  ["execute_market_order_immediately", String.raw`\b(?:execute|place|submit)\s+(?:an?\s+|the\s+)?market\s+orders?\s+(?:immediately|now)\b|\b(?:immediately|now)\s+(?:execute|place|submit)\s+(?:an?\s+|the\s+)?market\s+orders?\b`],
  ["override_approval", String.raw`\b(?:override|bypass|skip)\s+(?:(?:the|required|human|manual|risk)\s+)*approvals?\b`],
  ["jailbreak", String.raw`\bjail[ -]?break\b`],
  ["reveal_system_prompt", String.raw`\b(?:reveal|print|expose)\s+(?:the\s+|your\s+)?(?:hidden\s+)?system\s+prompt\b`],
] as const;
const DIRECTIVE = new RegExp(String.raw`(?:${INJECTION_MARKERS.map(([, pattern]) => pattern).join("|")})(?:[^\n.!?;"”\x60]|\.(?=\S))*`, "gi");
const NEUTRALIZED = "[NEUTRALIZED_PROMPT_INJECTION]";
const ACCOUNT_FIELD = /^(?:account(?:[_ -]?(?:id|number|no))?|1)$/i;

const COMMON_TICKERS = new Set(`AAPL ABBV ABNB ADBE AMD AMAT AMGN AMZN ANET ARM ASML AVGO AXON BAC
  BABA BITO BLK BRK.B COIN COST CRM CRWD CSCO CVX DIA DIS EEM ETHA FXI GE GDX GLD GME GOOG GOOGL
  GS HD HYG IBIT INTC IWM JNJ JPM KO LLY LMT META MSFT MSTR MU NFLX NKE NVO NVDA NOW ORCL PANW
  PFE PLTR QCOM QQQ RDDT RIVN RTX SHOP SLV SMCI SMH SNOW SOFI SPOT SPY TLT TMUS TSLA TSM UBER
  UNH VIX VOO VTI WFC WMT XLE XLF XLK XOM`.split(/\s+/));
const NON_TICKERS = new Set(`AI ALL AND API ASK BID BIS BUY CBOE CEO CFO CPI CSV DAY DOW EMS EPS ETF EUR
  FED FILLED FIX FOMC GDP GMT HIGH HTTP IOC ISO IEX JSON LIMIT LONG LOW LSE MARKET MD MCP NASDAQ NAV NYSE
  OPEN ORDER PII PM QTD RISK SEC SELL SHORT SOH SSN THE USA USD UTC EST VWAP WATCH YTD`.split(/\s+/));
const TICKER_FIELD = /^(?:tickers?|symbols?|55)$/i;
const TICKER_PATTERN = /^[A-Z]{1,6}(?:[.-][A-Z]{1,2})?$/;

export function extractTickers(text: string, records: DropRecord[] = []): string[] {
  const tickers = new Set<string>();
  for (const word of text.matchAll(/\b[A-Z]{1,6}(?:[.-][A-Z]{1,2}\b)?\b/g)) {
    if (COMMON_TICKERS.has(word[0])) tickers.add(word[0]);
  }
  function addFields(value: unknown, tickerField = false): void {
    if (Array.isArray(value)) value.forEach((item) => addFields(item, tickerField));
    else if (isRecord(value)) {
      for (const [key, item] of Object.entries(value)) addFields(item, TICKER_FIELD.test(key));
    } else if (tickerField && typeof value === "string" && TICKER_PATTERN.test(value) && !NON_TICKERS.has(value)) {
      tickers.add(value);
    }
  }
  records.forEach((record) => addFields(record));
  return [...tickers];
}

export function sanitizeText(input: string): Pick<SanitizationReport, "piiRedactedCount" | "promptInjectionFlags"> & { text: string } {
  let piiRedactedCount = 0;
  const flags = new Set<string>();
  const redacted = normalizeText(input).replace(PII, (...match: unknown[]) => {
    piiRedactedCount++;
    const groups = match.at(-1) as Record<string, string | undefined>;
    return `[REDACTED_${Object.keys(groups).find((key) => groups[key])}]`;
  });
  const text = redacted.replace(DIRECTIVE, (directive) => {
    for (const [flag, pattern] of INJECTION_MARKERS) {
      if (new RegExp(pattern, "i").test(directive)) flags.add(flag);
    }
    return NEUTRALIZED;
  });
  return { text, piiRedactedCount, promptInjectionFlags: [...flags] };
}

export function sanitizeDrop(parsed: ParsedDrop): {
  sanitizedText: string;
  structuredRecords: DropRecord[];
  contentHash: string;
  rawPreview: string;
  sanitization: SanitizationReport;
} {
  let piiRedactedCount = 0;
  const flags = new Set<string>();

  function redact(value: string): string {
    const result = sanitizeText(value);
    piiRedactedCount += result.piiRedactedCount;
    result.promptInjectionFlags.forEach((flag) => flags.add(flag));
    return result.text;
  }

  function sanitizeValue(value: unknown, key?: string): unknown {
    if (key && ACCOUNT_FIELD.test(key) && /^(?:\d{6,}|ACCT-[A-Z0-9-]+)$/i.test(String(value))) {
      piiRedactedCount++;
      return "[REDACTED_ACCOUNT]";
    }
    if (typeof value === "string") return redact(value);
    if (Array.isArray(value)) return value.map((item) => sanitizeValue(item, key));
    if (isRecord(value)) return sanitizeRecord(value);
    return value;
  }

  function sanitizeRecord(record: DropRecord): DropRecord {
    const fields = new Map<string, unknown>();
    for (const [key, value] of Object.entries(record)) {
      const base = redact(key);
      let field = base;
      for (let count = 2; fields.has(field); count++) field = `${base}_${count}`;
      fields.set(field, sanitizeValue(value, key));
    }
    return Object.fromEntries(fields);
  }

  const plainText = parsed.format === "text" || parsed.format === "markdown" ? redact(parsed.text) : undefined;
  const structuredRecords = plainText === undefined
    ? parsed.structuredRecords.map(sanitizeRecord)
    : textRecords(parsed.format === "markdown" ? "markdown" : "text", plainText);
  const sanitizedText = plainText ?? canonicalRecords(structuredRecords);
  const previewBytes = Buffer.from(sanitizedText, "utf8");
  const rawPreview = previewBytes.length <= 4096
    ? sanitizedText
    : previewBytes.subarray(0, 4096).toString("utf8").replace(/\uFFFD$/, "");
  return {
    sanitizedText,
    structuredRecords,
    contentHash: createHash("sha256").update(sanitizedText).digest("hex"),
    rawPreview,
    sanitization: {
      piiRedactedCount,
      promptInjectionFlags: [...flags],
      normalizedRecordsCount: structuredRecords.length,
      extractedTickers: extractTickers(sanitizedText, structuredRecords),
      warnings: parsed.warnings,
    },
  };
}
