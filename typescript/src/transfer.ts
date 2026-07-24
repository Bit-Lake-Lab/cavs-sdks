/**
 * Streaming data-plane primitives (CONTRACT.md §5, §6, §P6).
 *
 * Everything here streams: files are hashed and transferred chunk-by-chunk and
 * are NEVER read whole into memory. Downloads are verified (sha256 === oid) and
 * atomically renamed; temp files are removed on failure; path traversal is
 * guarded.
 */

import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

import { ChecksumError, DownloadError, UploadError } from "./errors.js";
import type { ProgressCallback } from "./types.js";

/** A local file discovered for upload. */
export interface LocalFile {
  /** Absolute path on disk. */
  absPath: string;
  /** Path relative to the upload root, using forward slashes. */
  relPath: string;
  oid: string;
  size: number;
}

export interface HashOptions {
  signal?: AbortSignal;
  onProgress?: (loaded: number) => void;
  /** Chunk size for the read stream; the resulting oid is independent of this. */
  highWaterMark?: number;
}

/**
 * Compute the streaming sha256 ("oid") and byte size of a file. The whole file
 * is never buffered in memory.
 */
export async function sha256File(
  filePath: string,
  opts: HashOptions = {},
): Promise<{ oid: string; size: number }> {
  throwIfAborted(opts.signal);
  const hash = createHash("sha256");
  let size = 0;
  const stream = createReadStream(filePath, { highWaterMark: opts.highWaterMark });

  await new Promise<void>((resolve, reject) => {
    const onAbort = () => stream.destroy(abortError(opts.signal));
    if (opts.signal) {
      opts.signal.addEventListener("abort", onAbort, { once: true });
    }
    stream.on("data", (chunk: string | Buffer) => {
      hash.update(chunk);
      size += chunk.length;
      opts.onProgress?.(size);
    });
    stream.on("error", (err) => {
      opts.signal?.removeEventListener("abort", onAbort);
      reject(err);
    });
    stream.on("end", () => {
      opts.signal?.removeEventListener("abort", onAbort);
      resolve();
    });
  });

  return { oid: hash.digest("hex"), size };
}

/**
 * Recursively enumerate the files under `root` (or the single file). Returns
 * entries with relative paths using forward slashes. Symlinks are not followed.
 */
export async function collectFiles(root: string): Promise<Array<{ absPath: string; relPath: string }>> {
  const stat = await fs.stat(root);
  if (stat.isFile()) {
    return [{ absPath: path.resolve(root), relPath: path.basename(root) }];
  }
  if (!stat.isDirectory()) {
    throw new UploadError(`Not a regular file or directory: ${root}`);
  }
  const out: Array<{ absPath: string; relPath: string }> = [];
  const base = path.resolve(root);
  async function walk(dir: string): Promise<void> {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(abs);
      } else if (entry.isFile()) {
        const rel = path.relative(base, abs).split(path.sep).join("/");
        out.push({ absPath: abs, relPath: rel });
      }
    }
  }
  await walk(base);
  out.sort((a, b) => (a.relPath < b.relPath ? -1 : a.relPath > b.relPath ? 1 : 0));
  return out;
}

/**
 * Prepare local files for upload: enumerate, then compute streamed oid + size
 * for each (CONTRACT.md §5.1 — fail fast before opening a session).
 */
export async function prepareUpload(
  root: string,
  opts: { signal?: AbortSignal; onProgress?: ProgressCallback } = {},
): Promise<LocalFile[]> {
  const found = await collectFiles(root);
  const files: LocalFile[] = [];
  for (const f of found) {
    const { oid, size } = await sha256File(f.absPath, {
      signal: opts.signal,
      onProgress: (loaded) =>
        opts.onProgress?.({ phase: "hash", path: f.relPath, loaded, total: 0 }),
    });
    files.push({ ...f, oid, size });
  }
  return files;
}

/** A counting Node Readable that reports bytes read (for upload progress). */
export function countingReadStream(
  filePath: string,
  onChunk: (bytes: number) => void,
): Readable {
  const stream = createReadStream(filePath);
  stream.on("data", (chunk: string | Buffer) => onChunk(chunk.length));
  return stream;
}

/**
 * Stream an HTTP response body to a deterministic temp file inside `destDir`
 * while hashing, verify sha256 === oid, then atomically rename to `relPath`.
 * On any failure the temp file is removed. Guards against path traversal.
 */
export async function downloadToFile(
  body: ReadableStream<Uint8Array> | null,
  args: {
    destDir: string;
    relPath: string;
    oid: string;
    size?: number;
    onProgress?: ProgressCallback;
    signal?: AbortSignal;
  },
): Promise<{ path: string; oid: string; size: number }> {
  const target = safeJoin(args.destDir, args.relPath);
  await fs.mkdir(path.dirname(target), { recursive: true });

  // Deterministic temp path (same directory → rename stays atomic on one fs).
  const tmp = path.join(path.dirname(target), `.cavs-download-${args.oid}.part`);

  if (!body) {
    throw new DownloadError(`Empty response body while downloading ${args.relPath}`);
  }

  const hash = createHash("sha256");
  let size = 0;
  const nodeReadable = Readable.fromWeb(body as any);
  // Hash + count as bytes pass through, without buffering the whole file.
  const hashing = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      hash.update(chunk);
      size += chunk.length;
      args.onProgress?.({
        phase: "download",
        path: args.relPath,
        loaded: size,
        total: args.size ?? 0,
      });
      cb(null, chunk);
    },
  });

  try {
    await pipeline(nodeReadable, hashing, createWriteStream(tmp), { signal: args.signal });
  } catch (err) {
    await safeUnlink(tmp);
    throw err instanceof ChecksumError
      ? err
      : new DownloadError(`Failed to download ${args.relPath}`, { cause: err });
  }

  const digest = hash.digest("hex");
  if (digest !== args.oid) {
    await safeUnlink(tmp);
    throw new ChecksumError(
      `Checksum mismatch for ${args.relPath}: expected ${args.oid}, got ${digest}`,
    );
  }

  await fs.rename(tmp, target);
  return { path: args.relPath, oid: args.oid, size };
}

/**
 * Join `destDir` and a relative member path, refusing anything that would
 * escape `destDir` (path-traversal guard, CONTRACT.md §2).
 */
export function safeJoin(destDir: string, relPath: string): string {
  if (path.isAbsolute(relPath)) {
    throw new DownloadError(`Refusing absolute path in artifact: ${relPath}`);
  }
  const base = path.resolve(destDir);
  const target = path.resolve(base, relPath);
  const withSep = base.endsWith(path.sep) ? base : base + path.sep;
  if (target !== base && !target.startsWith(withSep)) {
    throw new DownloadError(`Path traversal detected in artifact member: ${relPath}`);
  }
  return target;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw abortError(signal);
  }
}

function abortError(signal?: AbortSignal): Error {
  const reason = signal?.reason;
  return reason instanceof Error ? reason : new Error("Operation aborted");
}

async function safeUnlink(p: string): Promise<void> {
  try {
    await fs.unlink(p);
  } catch {
    // Best-effort cleanup.
  }
}
