"use client";

import { Fragment } from "react";
import { cn } from "@/components/desk/ui";

/**
 * Safe board-message formatter. Renders React nodes only (never raw HTML):
 *   - blank lines split blocks; `- ` / `* ` / `• ` lines become compact bullets
 *   - `**bold**` and `` `code` `` inline marks
 *   - auto-emphasis (monospace tabular numerals) for FIX exec ids, policy
 *     references, USD amounts, percentages and desk ids (tkt_/drop_/sig_/fevt_)
 */

/* Order matters: marks first, then the most specific entity patterns. */
const TOKEN_SOURCE = [
  String.raw`(\*\*[^*\n]+\*\*)`, // 1 bold
  "(`[^`\\n]+`)", // 2 code
  String.raw`(FIX\s?#\d+)`, // 3 FIX exec id
  String.raw`(POLICY-\w+(?:[.-]\w+)*)`, // 4 policy rule id
  String.raw`(Policy\s+§?\d+\.\d+|Policy\s+§\d+|§\d+(?:\.\d+)?)`, // 5 policy section
  String.raw`(\$\d+(?:,\d{3})*(?:\.\d+)?(?:[KMB](?![A-Za-z]))?)`, // 6 USD
  String.raw`([-−+]?\d+(?:\.\d+)?%)`, // 7 percent
  String.raw`(\b(?:tkt|drop|sig|fevt)_\w+(?:-\w+)*)`, // 8 desk ids
].join("|");

const BULLET = /^\s*(?:[-*•])\s+(.*)$/;
const HEADING = /^\s*#{1,4}\s+(.*)$/;

function renderInline(text: string, keyPrefix: string, allowMarks: boolean): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const pattern = new RegExp(TOKEN_SOURCE, "g");
  let cursor = 0;
  let index = 0;
  let match: RegExpExecArray | null = pattern.exec(text);

  while (match !== null) {
    const token = match[0];
    if (token.length === 0) {
      pattern.lastIndex += 1;
      match = pattern.exec(text);
      continue;
    }
    if (match.index > cursor) nodes.push(text.slice(cursor, match.index));
    const key = `${keyPrefix}-${index}`;
    index += 1;

    if (match[1] !== undefined) {
      const inner = token.slice(2, -2);
      nodes.push(
        allowMarks ? (
          <strong key={key} className="font-semibold text-zinc-50">
            {renderInline(inner, key, false)}
          </strong>
        ) : (
          inner
        )
      );
    } else if (match[2] !== undefined) {
      nodes.push(
        <code
          key={key}
          className="desk-num rounded-[3px] border border-zinc-800/80 bg-[#07090d] px-1 py-px text-[11.5px] text-zinc-200"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (match[3] !== undefined) {
      nodes.push(
        <span key={key} className="desk-num whitespace-nowrap text-[12px] font-medium text-cyan-300">
          {token}
        </span>
      );
    } else if (match[4] !== undefined || match[5] !== undefined) {
      nodes.push(
        <span key={key} className="desk-num whitespace-nowrap text-[12px] font-medium text-amber-300">
          {token}
        </span>
      );
    } else if (match[6] !== undefined) {
      nodes.push(
        <span key={key} className="desk-num whitespace-nowrap text-[12px] font-medium text-zinc-50">
          {token}
        </span>
      );
    } else if (match[7] !== undefined) {
      const negative = token.startsWith("-") || token.startsWith("−");
      nodes.push(
        <span
          key={key}
          className={cn(
            "desk-num whitespace-nowrap text-[12px] font-medium",
            negative ? "text-rose-300" : "text-zinc-50"
          )}
        >
          {token}
        </span>
      );
    } else {
      nodes.push(
        <span key={key} className="desk-num break-all text-[11.5px] text-zinc-400">
          {token}
        </span>
      );
    }

    cursor = match.index + token.length;
    match = pattern.exec(text);
  }

  if (cursor < text.length) nodes.push(text.slice(cursor));
  return nodes;
}

type Block =
  | { kind: "paragraph"; lines: string[] }
  | { kind: "list"; items: string[] }
  | { kind: "heading"; text: string };

function parseBlocks(body: string): Block[] {
  const blocks: Block[] = [];
  const chunks = body.replace(/\r\n?/g, "\n").split(/\n\s*\n/);

  for (const chunk of chunks) {
    const lines = chunk.split("\n").filter((line) => line.trim().length > 0);
    let paragraph: string[] = [];
    let items: string[] = [];

    const flushParagraph = () => {
      if (paragraph.length > 0) blocks.push({ kind: "paragraph", lines: paragraph });
      paragraph = [];
    };
    const flushList = () => {
      if (items.length > 0) blocks.push({ kind: "list", items });
      items = [];
    };

    for (const line of lines) {
      const bullet = BULLET.exec(line);
      // `**bold** …` starts with `*` but is not a bullet (BULLET requires whitespace after the marker).
      if (bullet) {
        flushParagraph();
        items.push(bullet[1]);
        continue;
      }
      flushList();
      const heading = HEADING.exec(line);
      if (heading) {
        flushParagraph();
        blocks.push({ kind: "heading", text: heading[1] });
        continue;
      }
      paragraph.push(line.trim());
    }
    flushParagraph();
    flushList();
  }

  return blocks;
}

export function MessageBody({ text, className }: { text: string; className?: string }) {
  const body = typeof text === "string" ? text.trim() : "";
  if (body.length === 0) {
    return <p className={cn("text-[12.5px] italic leading-5 text-zinc-600", className)}>(empty message)</p>;
  }

  const blocks = parseBlocks(body);

  return (
    <div className={cn("min-w-0 space-y-1.5 break-words text-[12.5px] leading-5 text-zinc-300", className)}>
      {blocks.map((block, blockIndex) => {
        const key = `b${blockIndex}`;
        if (block.kind === "heading") {
          return (
            <p key={key} className="text-[12px] font-semibold uppercase tracking-[0.04em] text-zinc-100">
              {renderInline(block.text, key, true)}
            </p>
          );
        }
        if (block.kind === "list") {
          return (
            <ul key={key} className="space-y-0.5">
              {block.items.map((item, itemIndex) => (
                <li key={`${key}-i${itemIndex}`} className="flex min-w-0 gap-2">
                  <span aria-hidden className="mt-[9px] h-1 w-1 shrink-0 rounded-full bg-zinc-600" />
                  <span className="min-w-0 flex-1">{renderInline(item, `${key}-i${itemIndex}`, true)}</span>
                </li>
              ))}
            </ul>
          );
        }
        return (
          <p key={key}>
            {block.lines.map((line, lineIndex) => (
              <Fragment key={`${key}-l${lineIndex}`}>
                {lineIndex > 0 ? <br /> : null}
                {renderInline(line, `${key}-l${lineIndex}`, true)}
              </Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}

export default MessageBody;
