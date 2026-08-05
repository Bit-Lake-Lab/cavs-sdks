"use client";

import { useCallback, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { bytes, compressionReduction, dedupReduction, duration, percent } from "@/lib/format";

interface PutResult {
  key: string;
  version_id: string;
  manifest_id: string;
  logical_bytes: number;
  unique_bytes: number;
  stored_bytes: number;
  deduped_bytes: number;
  chunks: number;
  unique_chunks: number;
  packs_sealed: number;
  duration_ms: number;
}

type Item =
  | { id: string; name: string; key: string; state: "uploading"; loaded: number; total: number }
  | { id: string; name: string; key: string; state: "done"; result: PutResult }
  | { id: string; name: string; key: string; state: "error"; message: string };

/**
 * Uploads files to a namespace and reports what each ingest actually cost.
 *
 * The four byte counts are shown apart rather than as one "savings" figure, because
 * they answer different questions: `logical` is what was sent, `unique` is what the
 * organization did not already have, `stored` is what landed in the bucket after
 * compression, and the gap between the first two is deduplication's doing.
 *
 * Uploading the same file twice is the demonstration worth running: the second pass
 * transfers the same bytes but stores none of them.
 */
export function Uploader({
  namespaceId,
  prefix = "",
}: {
  namespaceId: string;
  prefix?: string;
}) {
  const router = useRouter();
  const [items, setItems] = useState<Item[]>([]);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const keyPrefixRef = useRef<HTMLInputElement>(null);

  const upload = useCallback(
    (file: File, key: string) => {
      const id = `${key}-${performance.now()}`;
      setItems((prev) => [
        { id, name: file.name, key, state: "uploading", loaded: 0, total: file.size },
        ...prev,
      ]);

      // XHR rather than fetch: it is still the only way to get upload progress
      // events in a browser, and watching the bytes move is half the point here.
      const xhr = new XMLHttpRequest();
      const url = `/api/objects?namespaceId=${encodeURIComponent(namespaceId)}&key=${encodeURIComponent(key)}`;
      xhr.open("POST", url);
      xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");

      xhr.upload.onprogress = (e) => {
        setItems((prev) =>
          prev.map((it) =>
            it.id === id && it.state === "uploading"
              ? { ...it, loaded: e.loaded, total: e.total || file.size }
              : it,
          ),
        );
      };

      xhr.onload = () => {
        let parsed: unknown;
        try {
          parsed = JSON.parse(xhr.responseText);
        } catch {
          parsed = undefined;
        }
        if (xhr.status >= 200 && xhr.status < 300 && parsed) {
          setItems((prev) =>
            prev.map((it) =>
              it.id === id ? { id, name: file.name, key, state: "done", result: parsed as PutResult } : it,
            ),
          );
          router.refresh();
        } else {
          const message =
            (parsed as { message?: string; error?: string } | undefined)?.message ??
            (parsed as { error?: string } | undefined)?.error ??
            `Upload failed (${xhr.status})`;
          setItems((prev) =>
            prev.map((it) => (it.id === id ? { id, name: file.name, key, state: "error", message } : it)),
          );
        }
      };

      xhr.onerror = () => {
        setItems((prev) =>
          prev.map((it) =>
            it.id === id
              ? { id, name: file.name, key, state: "error", message: "Network error" }
              : it,
          ),
        );
      };

      xhr.send(file);
    },
    [namespaceId, router],
  );

  const handleFiles = useCallback(
    (files: FileList | null) => {
      if (!files) return;
      const base = (keyPrefixRef.current?.value ?? prefix).trim();
      const normalised = base && !base.endsWith("/") ? `${base}/` : base;
      for (const file of Array.from(files)) {
        upload(file, `${normalised}${file.name}`);
      }
    },
    [prefix, upload],
  );

  return (
    <div className="space-y-4">
      <label className="block">
        <span className="mb-1 block text-xs font-medium text-muted">Key prefix</span>
        <input
          ref={keyPrefixRef}
          defaultValue={prefix}
          placeholder="models/"
          className="w-full rounded-md border border-edge bg-ink px-3 py-2 text-sm text-white placeholder:text-muted/70 focus:border-accent-dim focus:outline-none"
        />
        <span className="mt-1 block text-[11px] text-muted">
          Each file is stored at <code>prefix + filename</code>. Slashes make folders.
        </span>
      </label>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          handleFiles(e.dataTransfer.files);
        }}
        onClick={() => inputRef.current?.click()}
        className={`cursor-pointer rounded-xl border-2 border-dashed px-6 py-10 text-center transition ${
          dragging ? "border-accent bg-accent-dim/20" : "border-edge hover:border-accent-dim"
        }`}
      >
        <p className="text-sm font-medium">Drop files here, or click to choose</p>
        <p className="mt-1 text-xs text-muted">
          The body streams straight into the chunker — nothing is buffered whole.
        </p>
        <input
          ref={inputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => {
            handleFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      {items.length > 0 && (
        <ul className="space-y-2">
          {items.map((item) => (
            <li key={item.id} className="rounded-lg border border-edge bg-ink/50 px-4 py-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="mono break-key text-sm">{item.key}</span>
                {item.state === "done" && (
                  <span className="text-[11px] text-muted">
                    {duration(item.result.duration_ms)} · v{item.result.version_id.slice(0, 8)}
                  </span>
                )}
              </div>

              {item.state === "uploading" && (
                <div className="mt-2">
                  <div className="h-1.5 overflow-hidden rounded-full bg-edge">
                    <div
                      className="h-full bg-accent transition-all"
                      style={{ width: `${item.total ? (item.loaded / item.total) * 100 : 0}%` }}
                    />
                  </div>
                  <p className="mt-1.5 text-[11px] text-muted">
                    {bytes(item.loaded)} / {bytes(item.total)}
                  </p>
                </div>
              )}

              {item.state === "error" && (
                <p className="mt-1.5 text-xs text-danger">{item.message}</p>
              )}

              {item.state === "done" && <IngestBreakdown result={item.result} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function IngestBreakdown({ result }: { result: PutResult }) {
  const dedupPct = dedupReduction(result.logical_bytes, result.unique_bytes);
  const compressionPct = compressionReduction(result.unique_bytes, result.stored_bytes);
  const fullyDeduplicated = result.unique_bytes === 0 && result.logical_bytes > 0;

  return (
    <div className="mt-3 space-y-2">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Metric label="Sent" value={bytes(result.logical_bytes)} hint="logical" />
        <Metric
          label="New"
          value={bytes(result.unique_bytes)}
          hint="not already held"
          tone={fullyDeduplicated ? "good" : "default"}
        />
        <Metric label="Stored" value={bytes(result.stored_bytes)} hint="after compression" />
        <Metric
          label="Deduplicated"
          value={bytes(result.deduped_bytes)}
          hint={percent(dedupPct)}
          tone={result.deduped_bytes > 0 ? "good" : "default"}
        />
      </div>

      <p className="text-[11px] leading-relaxed text-muted">
        {result.chunks} chunk{result.chunks === 1 ? "" : "s"}, {result.unique_chunks} new
        {result.packs_sealed > 0 && `, ${result.packs_sealed} pack(s) sealed`}. Deduplication
        removed {percent(dedupPct)}; compression removed a further {percent(compressionPct)} of
        what was left.
        {fullyDeduplicated && (
          <strong className="text-accent">
            {" "}
            Every chunk was already held — this upload stored nothing.
          </strong>
        )}
      </p>
    </div>
  );
}

function Metric({
  label,
  value,
  hint,
  tone = "default",
}: {
  label: string;
  value: string;
  hint: string;
  tone?: "default" | "good";
}) {
  return (
    <div>
      <div className="text-[10px] uppercase tracking-wider text-muted">{label}</div>
      <div className={`mono text-sm font-semibold ${tone === "good" ? "text-accent" : "text-white"}`}>
        {value}
      </div>
      <div className="text-[10px] text-muted">{hint}</div>
    </div>
  );
}
