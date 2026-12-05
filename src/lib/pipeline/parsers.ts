import type { IngestFormat, IngestRequest } from "@/lib/contracts/ingest";

export type DropRecord = Record<string, unknown>;

export interface ParsedDrop {
  format: IngestFormat;
  structuredRecords: DropRecord[];
  text: string;
  warnings: string[];
}

export class DropParseError extends Error {}

export function isRecord(value: unknown): value is DropRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function normalizeText(value: string): string {
  return value.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim();
}

function orderedValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(orderedValue);
  if (!isRecord(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, orderedValue(value[key])]));
}

export function canonicalRecords(records: DropRecord[]): string {
  return records.map((record) => JSON.stringify(orderedValue(record))).join("\n");
}

export function textRecords(format: "text" | "markdown", text: string): DropRecord[] {
  if (!text) return [];
  if (format === "text") return [{ text }];
  return text.split(/\n(?=#{1,6}[ \t]+\S)/).map((section) => {
    const heading = /^#{1,6}[ \t]+(.+?)\s*#*$/m.exec(section.split("\n", 1)[0]);
    if (!heading) return { text: section.trim() };
    return { heading: heading[1], text: section.slice(heading[0].length).trim() };
  });
}

function parseCsv(text: string, warnings: string[]): DropRecord[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let closedQuote = false;
  const endField = () => {
    row.push(field.trim());
    field = "";
    closedQuote = false;
  };
  const endRow = () => {
    endField();
    if (row.some(Boolean)) rows.push(row);
    row = [];
  };

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') field += char;
      else if (text[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        quoted = false;
        closedQuote = true;
      }
    } else if (char === ",") endField();
    else if (char === "\n") endRow();
    else if (char === '"' && !field.trim() && !closedQuote) {
      field = "";
      quoted = true;
    } else if (closedQuote && char.trim()) {
      throw new DropParseError("Unexpected content after a quoted CSV field.");
    } else if (!closedQuote) field += char;
  }

  if (quoted) throw new DropParseError("A quoted CSV field was left open.");
  endRow();
  const [headers = [], ...data] = rows;
  if (headers.some((header) => !header) || new Set(headers).size !== headers.length) {
    throw new DropParseError("CSV headers must be non-empty and unique.");
  }
  if (data.some((values) => values.length !== headers.length)) {
    warnings.push("Some CSV rows have a different number of fields than the header.");
  }
  return data.map((values) => Object.fromEntries([
    ...headers.map((header, index) => [header, values[index] ?? ""]),
    ...values.slice(headers.length).map((value, index) => [`extra_column_${headers.length + index + 1}`, value]),
  ]));
}

function parseFix(text: string, warnings: string[]): DropRecord[] {
  if (!/^\d+=/.test(text)) return parseCsv(text, warnings);
  // A FIX feed may concatenate messages without line breaks. Tag 8 starts a new message.
  const messages = text.split(/\n+|(?<=[|\x01])(?=8=)/).filter((line) => line.trim());
  return messages.map((message) => {
    const fields = new Map<string, string | string[]>();
    for (const segment of message.split(/[|\x01]/)) {
      if (!segment.trim()) continue;
      const tag = /^\s*(\d+)=(.*)$/.exec(segment);
      if (!tag) throw new DropParseError("FIX fields must use numeric tag=value notation.");
      const [, key, raw] = tag;
      const value = raw.trim();
      const previous = fields.get(key);
      fields.set(key, Array.isArray(previous) ? [...previous, value] : previous === undefined ? value : [previous, value]);
    }
    const record: DropRecord = Object.fromEntries(fields);
    if (typeof record["17"] === "string") record.fix_exec_id = `FIX #${record["17"]}`;
    if (typeof record["55"] === "string") record.ticker = record["55"];
    return record;
  });
}

function parseJson(rawPayload: IngestRequest["rawPayload"]): DropRecord[] {
  let value: unknown = rawPayload;
  if (typeof rawPayload === "string") {
    try {
      value = JSON.parse(normalizeText(rawPayload));
    } catch {
      throw new DropParseError("The uploaded JSON is invalid.");
    }
  }
  // Preserve nested objects and arrays, including scalar values in JSON files.
  const items = Array.isArray(value) ? value : [value];
  return items.map((item) => isRecord(item) ? item : { value: item });
}

export function parsePayload(format: IngestFormat, rawPayload: IngestRequest["rawPayload"]): ParsedDrop {
  const warnings: string[] = [];
  if (format === "json") {
    const structuredRecords = parseJson(rawPayload);
    return { format, structuredRecords, text: canonicalRecords(structuredRecords), warnings };
  }
  if (typeof rawPayload !== "string") throw new DropParseError(`The ${format} format requires a text payload.`);
  const text = normalizeText(rawPayload);
  if (format === "markdown" || format === "text") {
    return { format, structuredRecords: textRecords(format, text), text, warnings };
  }
  const structuredRecords = format === "fix" ? parseFix(text, warnings) : parseCsv(text, warnings);
  return { format, structuredRecords, text: canonicalRecords(structuredRecords), warnings };
}
