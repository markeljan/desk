"use client";

import {
  Braces,
  Check,
  ChevronDown,
  ClipboardPaste,
  CornerDownLeft,
  FileText,
  Upload,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { fmtBytes, fmtInt } from "@/components/desk/format";
import {
  ACCEPT_ATTR,
  detectFormat,
  FORMAT_LABEL,
  isAcceptedFile,
  MAX_UPLOAD_BYTES,
} from "@/components/desk/ingest";
import type { DropUploaderProps } from "@/components/desk/types";
import {
  Badge,
  Button,
  cn,
  INPUT_BASE,
  Num,
  ProgressRail,
  SectionHeader,
  Spinner,
  SURFACE_CARD,
} from "@/components/desk/ui";

type UploadStatus = "queued" | "uploading" | "done" | "failed";

interface UploadRow {
  id: number;
  name: string;
  size: number;
  status: UploadStatus;
}

const MAX_VISIBLE_ROWS = 4;

const PASTE_PLACEHOLDER =
  '{ "headline": "NVDA supplier checks firm", "tickers": ["NVDA"] }\n\n…or paste CSV rows, a FIX message, markdown, or plain text';

function hasFiles(event: React.DragEvent): boolean {
  const types = event.dataTransfer?.types;
  if (!types) return true;
  return Array.from(types).includes("Files");
}

function UploadStatusCell({ status }: { status: UploadStatus }) {
  switch (status) {
    case "uploading":
      return (
        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-cyan-300">
          <Spinner className="h-3 w-3 text-cyan-400" />
          Sanitizing…
        </span>
      );
    case "done":
      return (
        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-emerald-300">
          <Check aria-hidden className="h-3 w-3 text-emerald-400" strokeWidth={2.6} />
          Ingested
        </span>
      );
    case "failed":
      return (
        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-rose-300">
          <X aria-hidden className="h-3 w-3 text-rose-400" strokeWidth={2.6} />
          Failed
        </span>
      );
    default:
      return <span className="shrink-0 text-[11px] text-zinc-500">Queued</span>;
  }
}

export function DropUploader({ busy, onUploadFile, onIngestPaste }: DropUploaderProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const dragDepth = useRef(0);
  const nextId = useRef(0);
  const mounted = useRef(true);

  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [rows, setRows] = useState<UploadRow[]>([]);
  const [rejected, setRejected] = useState<string[]>([]);

  const [pasteOpen, setPasteOpen] = useState(false);
  const [text, setText] = useState("");
  const [sourceName, setSourceName] = useState("");

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const zoneDisabled = uploading || busy.upload === true;
  const pasteBusy = busy.paste === true;
  const pasteBlank = text.trim().length === 0;
  const pasteFormat = useMemo(() => detectFormat(text), [text]);

  const setRowStatus = (id: number, status: UploadStatus) => {
    if (!mounted.current) return;
    setRows((prev) => prev.map((row) => (row.id === id ? { ...row, status } : row)));
  };

  const handleFiles = async (input: FileList | File[] | null | undefined) => {
    const files = input ? Array.from(input) : [];
    if (files.length === 0 || zoneDisabled) return;

    const accepted: File[] = [];
    const rejects: string[] = [];
    for (const file of files) {
      if (!isAcceptedFile(file.name)) rejects.push(`${file.name} — unsupported type`);
      else if (file.size > MAX_UPLOAD_BYTES) rejects.push(`${file.name} — exceeds ${fmtBytes(MAX_UPLOAD_BYTES)}`);
      else if (file.size === 0) rejects.push(`${file.name} — empty file`);
      else accepted.push(file);
    }
    setRejected(rejects);
    if (accepted.length === 0) return;

    const queued: UploadRow[] = accepted.map((file) => {
      nextId.current += 1;
      return { id: nextId.current, name: file.name, size: file.size, status: "queued" };
    });
    setRows((prev) => [...prev, ...queued].slice(-MAX_VISIBLE_ROWS));
    setUploading(true);

    // Sequential on purpose: each drop flows sanitizer → Atlas → Cognee in order.
    for (let index = 0; index < accepted.length; index += 1) {
      const row = queued[index];
      setRowStatus(row.id, "uploading");
      let ok = false;
      try {
        ok = (await onUploadFile(accepted[index])) !== null;
      } catch {
        ok = false;
      }
      setRowStatus(row.id, ok ? "done" : "failed");
    }

    if (mounted.current) setUploading(false);
  };

  const openPicker = () => {
    if (zoneDisabled) return;
    inputRef.current?.click();
  };

  const submitPaste = async () => {
    if (pasteBlank || pasteBusy) return;
    let ok = false;
    try {
      ok = (await onIngestPaste(text, sourceName.trim() || undefined)) !== null;
    } catch {
      ok = false;
    }
    if (ok && mounted.current) {
      setText("");
      setSourceName("");
    }
  };

  return (
    <section className="space-y-2.5">
      <SectionHeader
        index="02"
        icon={Upload}
        tone="cyan"
        title="Universal Drop-In"
        subtitle={
          <>
            Drag &amp; drop or paste — <span className="desk-num">POST /api/ingest</span>
          </>
        }
        right={
          <Button
            variant={pasteOpen ? "cyan" : "ghost"}
            size="xs"
            icon={ClipboardPaste}
            aria-expanded={pasteOpen}
            aria-controls="desk-paste-panel"
            onClick={() => setPasteOpen((open) => !open)}
          >
            Paste raw JSON / text
            <ChevronDown
              aria-hidden
              className={cn("h-3 w-3 shrink-0 transition-transform duration-150", pasteOpen ? "rotate-180" : "")}
            />
          </Button>
        }
      />

      <div
        role="button"
        tabIndex={zoneDisabled ? -1 : 0}
        aria-disabled={zoneDisabled || undefined}
        aria-label="Upload data files: drop .csv, .json, .md, .txt or .fix files, or press Enter to browse"
        onClick={openPicker}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openPicker();
          }
        }}
        onDragEnter={(event) => {
          if (!hasFiles(event)) return;
          event.preventDefault();
          dragDepth.current += 1;
          if (!zoneDisabled) setDragging(true);
        }}
        onDragOver={(event) => {
          if (!hasFiles(event)) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = zoneDisabled ? "none" : "copy";
        }}
        onDragLeave={(event) => {
          if (!hasFiles(event)) return;
          dragDepth.current = Math.max(0, dragDepth.current - 1);
          if (dragDepth.current === 0) setDragging(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          dragDepth.current = 0;
          setDragging(false);
          void handleFiles(event.dataTransfer?.files);
        }}
        className={cn(
          "desk-grid-bg relative flex h-[76px] min-w-0 items-center gap-3 overflow-hidden rounded-md border border-dashed px-3 transition-colors duration-150",
          dragging
            ? "border-cyan-400/70 bg-cyan-500/[0.07]"
            : "border-zinc-700/80 bg-[#0d1117] hover:border-zinc-500 hover:bg-[#151b23]",
          zoneDisabled ? "cursor-progress opacity-80" : "cursor-pointer"
        )}
      >
        <span
          aria-hidden
          className={cn(
            "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border transition-colors duration-150",
            dragging
              ? "border-cyan-400/60 bg-cyan-500/15 text-cyan-300"
              : "border-zinc-700/80 bg-[#151b23] text-zinc-400"
          )}
        >
          {zoneDisabled ? <Spinner className="h-4 w-4 text-cyan-400" /> : <Upload className="h-4 w-4" strokeWidth={2} />}
        </span>
        <span className="block min-w-0 flex-1">
          <span className="block truncate text-[12.5px] font-medium leading-5 text-zinc-100">
            {dragging ? (
              "Release to ingest"
            ) : zoneDisabled ? (
              "Ingesting — sanitizer → MongoDB → Cognee"
            ) : (
              <>
                Drop <span className="desk-num text-[12px] text-cyan-300">.csv .json .md .txt .fix</span> files
              </>
            )}
          </span>
          <span className="block truncate text-[11.5px] leading-4 text-zinc-500">
            or <span className="font-medium text-zinc-300 underline decoration-zinc-600 underline-offset-2">browse</span>
            {" · "}
            <span className="desk-num">multipart/form-data</span>
            {" · up to "}
            <span className="desk-num">{fmtBytes(MAX_UPLOAD_BYTES)}</span> each
          </span>
        </span>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={ACCEPT_ATTR}
          tabIndex={-1}
          aria-hidden
          className="hidden"
          onClick={(event) => event.stopPropagation()}
          onChange={(event) => {
            const picked = event.target.files ? Array.from(event.target.files) : [];
            // Reset so picking the same file again still fires onChange.
            event.target.value = "";
            void handleFiles(picked);
          }}
        />
        {zoneDisabled ? <ProgressRail tone="cyan" className="absolute inset-x-0 bottom-0" /> : null}
      </div>

      {rejected.length > 0 ? (
        <div
          role="alert"
          className="flex items-start gap-1.5 rounded border border-rose-500/30 bg-rose-500/[0.07] px-2 py-1.5 text-[11.5px] leading-4 text-rose-200"
        >
          <X aria-hidden className="mt-px h-3 w-3 shrink-0 text-rose-400" strokeWidth={2.6} />
          <span className="min-w-0 flex-1 space-y-0.5">
            {rejected.map((line, index) => (
              <span key={`${index}-${line}`} className="desk-num block break-words text-[11px]">
                {line}
              </span>
            ))}
          </span>
          <button
            type="button"
            onClick={() => setRejected([])}
            aria-label="Dismiss rejected files"
            className="shrink-0 rounded p-0.5 text-rose-300/70 transition-colors hover:bg-rose-500/15 hover:text-rose-200"
          >
            <X aria-hidden className="h-3 w-3" />
          </button>
        </div>
      ) : null}

      {rows.length > 0 ? (
        <ul className={cn(SURFACE_CARD, "divide-y divide-zinc-800/80")}>
          {rows.map((row) => (
            <li key={row.id} className="flex min-w-0 items-center gap-2 px-2.5 py-1.5">
              <FileText aria-hidden className="h-3.5 w-3.5 shrink-0 text-zinc-500" strokeWidth={2} />
              <span title={row.name} className="desk-num min-w-0 flex-1 truncate text-[11.5px] text-zinc-200">
                {row.name}
              </span>
              <Num className="shrink-0 text-[11px] text-zinc-500">{fmtBytes(row.size)}</Num>
              <UploadStatusCell status={row.status} />
            </li>
          ))}
        </ul>
      ) : null}

      {pasteOpen ? (
        <div id="desk-paste-panel" className={cn(SURFACE_CARD, "desk-animate-rise space-y-2 p-2")}>
          <textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                event.preventDefault();
                void submitPaste();
              }
            }}
            placeholder={PASTE_PLACEHOLDER}
            aria-label="Raw JSON or text to ingest"
            spellCheck={false}
            autoComplete="off"
            disabled={pasteBusy}
            className={cn(INPUT_BASE, "desk-num block h-24 resize-none py-2 leading-[18px]")}
          />
          <div className="flex min-w-0 items-center gap-2">
            <Badge tone={pasteBlank ? "zinc" : "cyan"} icon={Braces} title="Detected format">
              {pasteBlank ? "Format" : FORMAT_LABEL[pasteFormat]}
            </Badge>
            <Num className="shrink-0 text-[10.5px] text-zinc-500">{fmtInt(text.length)} chars</Num>
            <input
              type="text"
              value={sourceName}
              onChange={(event) => setSourceName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void submitPaste();
                }
              }}
              placeholder="source name (optional)"
              aria-label="Source name (optional)"
              autoComplete="off"
              spellCheck={false}
              maxLength={120}
              disabled={pasteBusy}
              className={cn(INPUT_BASE, "h-7 min-w-0 flex-1")}
            />
            <Button
              variant="cyan"
              size="sm"
              icon={CornerDownLeft}
              loading={pasteBusy}
              disabled={pasteBlank}
              title="Ingest pasted content (⌘/Ctrl + Enter)"
              onClick={() => void submitPaste()}
            >
              Ingest Paste
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
