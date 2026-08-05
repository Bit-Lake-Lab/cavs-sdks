/**
 * Objects — the dedup data plane.
 *
 * An upload streams straight into the chunker: the object is never staged whole,
 * neither in memory here nor in the customer's bucket. What lands there are packs of
 * the chunks the organization did not already have, and what comes back is the
 * arithmetic of that — logical, unique, stored and deduplicated bytes, kept apart.
 *
 * A delete never removes chunks. Whether those bytes are still needed is garbage
 * collection's decision, because another object, another version, or another member
 * of the same dedup domain may reference exactly the same content.
 */

import type { HttpClient } from "../http.js";
import { DedupError, NotFoundError } from "../errors.js";
import type {
  BatchCheckChunk,
  BatchCheckResult,
  DeleteObjectResult,
  GetObjectResult,
  HeadObjectResult,
  ListObjectsResult,
  ListVersionsResult,
  PutObjectResult,
} from "../types.js";

/** Anything that can become a request body. A stream is fine and stays a stream. */
export type ObjectBody =
  | string
  | Uint8Array
  | ArrayBuffer
  | Blob
  | ReadableStream<Uint8Array>;

export interface PutObjectOptions {
  namespaceId: string;
  /** The object key. Slashes are meaningful and preserved; `..` is rejected server-side. */
  key: string;
  body: ObjectBody;
  contentType?: string;
  /**
   * Arbitrary metadata, sent as `X-Cavs-Meta-*` headers (the same convention as
   * S3's `x-amz-meta-*`). Keys are lower-cased by the server.
   */
  metadata?: Record<string, string>;
  /**
   * Byte length, used for `Content-Length`.
   *
   * Derived automatically for every body type except a stream. Supplying it for a
   * stream is worth doing: the server checks the plan's object-size limit and its
   * monthly allowance BEFORE ingesting, and with no length it cannot, so an upload
   * that should have been refused up front instead fails partway through.
   */
  size?: number;
  signal?: AbortSignal;
  /** Per-attempt timeout. Large objects need more than the 30s default. */
  timeoutMs?: number;
}

export interface GetObjectOptions {
  namespaceId: string;
  key: string;
  /** Read a specific version instead of the current one. */
  versionId?: string;
  /** Byte range, inclusive. `{ start: 0, end: 1023 }` is the first KiB. */
  range?: { start: number; end?: number };
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface HeadObjectOptions {
  namespaceId: string;
  key: string;
  versionId?: string;
  signal?: AbortSignal;
}

export interface DeleteObjectOptions {
  namespaceId: string;
  key: string;
  /**
   * Delete one version. Without it the whole key goes — and on a versioned
   * namespace that writes a delete marker instead, so the history survives.
   */
  versionId?: string;
  signal?: AbortSignal;
}

export interface ListObjectsOptions {
  namespaceId: string;
  prefix?: string;
  /** Set to `/` to get folder-like `common_prefixes` back. */
  delimiter?: string;
  startAfter?: string;
  limit?: number;
  signal?: AbortSignal;
}

export class ObjectsResource {
  constructor(private readonly http: HttpClient) {}

  /** `GET /namespaces/{id}/objects` */
  async list(opts: ListObjectsOptions): Promise<ListObjectsResult> {
    return this.http.requestJson<ListObjectsResult>({
      path: `/namespaces/${encodeURIComponent(opts.namespaceId)}/objects`,
      query: {
        prefix: opts.prefix,
        delimiter: opts.delimiter,
        start_after: opts.startAfter,
        limit: opts.limit,
      },
      signal: opts.signal,
    });
  }

  /** `GET /namespaces/{id}/versions/{key}` — the version chain, newest first. */
  async listVersions(opts: {
    namespaceId: string;
    key: string;
    limit?: number;
    signal?: AbortSignal;
  }): Promise<ListVersionsResult> {
    return this.http.requestJson<ListVersionsResult>({
      path: `/namespaces/${encodeURIComponent(opts.namespaceId)}/versions/${encodeKey(opts.key)}`,
      query: { limit: opts.limit },
      signal: opts.signal,
    });
  }

  /**
   * `POST /namespaces/{id}/objects?key=…` — ingest an object.
   *
   * Returns what the ingest actually cost, which is the reason to use this service
   * at all: how much you sent, how much was new, how much was stored, and how much
   * deduplication removed.
   */
  async put(opts: PutObjectOptions): Promise<PutObjectResult> {
    if (!opts.key) {
      throw new DedupError("An object key is required");
    }

    const prepared = prepareBody(opts.body, opts.size);
    const headers: Record<string, string> = {
      "Content-Type": opts.contentType ?? "application/octet-stream",
    };
    if (prepared.size !== undefined) {
      headers["Content-Length"] = String(prepared.size);
    }
    for (const [name, value] of Object.entries(opts.metadata ?? {})) {
      headers[`X-Cavs-Meta-${name}`] = value;
    }

    const res = await this.http.requestRaw({
      method: "POST",
      path: `/namespaces/${encodeURIComponent(opts.namespaceId)}/objects`,
      query: { key: opts.key },
      headers,
      bodyFactory: prepared.factory,
      // A stream can only be read once, so a retry would resend a drained body.
      retryable: prepared.replayable,
      init: prepared.stream ? ({ duplex: "half" } as RequestInit) : undefined,
      signal: opts.signal,
      timeoutMs: opts.timeoutMs,
    });
    return (await res.json()) as PutObjectResult;
  }

  /**
   * `GET /namespaces/{id}/objects/{key}` — restore an object.
   *
   * Resolves once the headers are in; the body is still streaming. The read
   * amplification the server reports is the honest cost of the restore, and it is
   * returned rather than dropped so a fragmented profile is visible here and not
   * only on the storage provider's invoice.
   */
  async get(opts: GetObjectOptions): Promise<GetObjectResult> {
    const headers: Record<string, string> = {};
    if (opts.range) {
      const end = opts.range.end !== undefined ? String(opts.range.end) : "";
      headers.Range = `bytes=${opts.range.start}-${end}`;
    }

    const res = await this.http.requestRaw({
      path: `/namespaces/${encodeURIComponent(opts.namespaceId)}/objects/${encodeKey(opts.key)}`,
      query: { version_id: opts.versionId },
      headers,
      signal: opts.signal,
      timeoutMs: opts.timeoutMs,
    });

    if (!res.body) {
      throw new DedupError(`The restore of ${opts.key} returned no body`);
    }

    const h = res.headers;
    const contentRange = h.get("content-range");
    const size = Number(h.get("content-length") ?? 0);

    return {
      key: opts.key,
      size,
      totalSize: totalFromContentRange(contentRange) ?? size,
      etag: h.get("etag") ?? "",
      contentType: h.get("content-type") ?? undefined,
      versionId: h.get("x-cavs-version-id") ?? undefined,
      manifestId: h.get("x-cavs-manifest-id") ?? undefined,
      partial: res.status === 206,
      packsTouched: numberOrUndefined(h.get("x-cavs-packs-touched")),
      readAmplification: numberOrUndefined(h.get("x-cavs-read-amplification")),
      body: res.body as ReadableStream<Uint8Array>,
      arrayBuffer: () => res.arrayBuffer(),
      text: () => res.text(),
    };
  }

  /**
   * `HEAD /namespaces/{id}/objects/{key}` — metadata only.
   *
   * Answered from the control plane alone: no pack is touched, so this stays cheap
   * enough to call before every read.
   */
  async head(opts: HeadObjectOptions): Promise<HeadObjectResult> {
    const res = await this.http.requestRaw({
      method: "HEAD",
      path: `/namespaces/${encodeURIComponent(opts.namespaceId)}/objects/${encodeKey(opts.key)}`,
      query: { version_id: opts.versionId },
      signal: opts.signal,
    });
    const h = res.headers;
    return {
      key: opts.key,
      size: Number(h.get("content-length") ?? 0),
      etag: h.get("etag") ?? "",
      contentType: h.get("content-type") ?? undefined,
      lastModified: h.get("last-modified") ?? undefined,
      versionId: h.get("x-cavs-version-id") ?? undefined,
      manifestId: h.get("x-cavs-manifest-id") ?? undefined,
    };
  }

  /** Whether a key exists, without throwing on the answer "no". */
  async exists(opts: HeadObjectOptions): Promise<boolean> {
    try {
      await this.head(opts);
      return true;
    } catch (err) {
      if (err instanceof NotFoundError) {
        return false;
      }
      throw err;
    }
  }

  /**
   * `DELETE /namespaces/{id}/objects/{key}` — remove a logical reference.
   *
   * The bytes stay until garbage collection decides nothing else references them.
   * A version under legal hold or inside its retention window is refused with a 403.
   */
  async delete(opts: DeleteObjectOptions): Promise<DeleteObjectResult> {
    return this.http.requestJson<DeleteObjectResult>({
      method: "DELETE",
      path: `/namespaces/${encodeURIComponent(opts.namespaceId)}/objects/${encodeKey(opts.key)}`,
      query: { version_id: opts.versionId },
      signal: opts.signal,
    });
  }
}

/**
 * `POST /domains/{id}/chunks:batch-check` — which chunks the tenant already holds.
 *
 * Lives on the domain, not the namespace, because deduplication is scoped to the
 * domain. Batches are capped server-side and every hash is metered: an unbounded
 * existence query is the cheapest content-probing tool there is.
 */
export async function batchCheck(
  http: HttpClient,
  domainId: string,
  chunks: BatchCheckChunk[],
  signal?: AbortSignal,
): Promise<BatchCheckResult> {
  return http.requestJson<BatchCheckResult>({
    method: "POST",
    path: `/domains/${encodeURIComponent(domainId)}/chunks:batch-check`,
    body: { chunks: chunks.map((c) => ({ hash: c.hash, length: c.length ?? 0 })) },
    signal,
  });
}

// --- helpers ---------------------------------------------------------------

/**
 * Percent-encode an object key without destroying its slashes.
 *
 * The route is a wildcard and a key's `/` separates path segments, so encoding the
 * key whole would turn `a/b.txt` into a single segment named `a%2Fb.txt` and every
 * nested key would 404.
 */
function encodeKey(key: string): string {
  return key.split("/").map(encodeURIComponent).join("/");
}

interface PreparedBody {
  factory: () => NonNullable<RequestInit["body"]>;
  size?: number;
  replayable: boolean;
  stream: boolean;
}

function prepareBody(body: ObjectBody, explicitSize?: number): PreparedBody {
  if (typeof body === "string") {
    const bytes = new TextEncoder().encode(body);
    return { factory: () => bytes, size: bytes.byteLength, replayable: true, stream: false };
  }
  if (body instanceof Uint8Array) {
    // `BodyInit` only admits views backed by an ArrayBuffer, while a caller's
    // `Uint8Array` is typed over `ArrayBufferLike` and might in principle be backed
    // by a SharedArrayBuffer. `fetch` accepts either; the cast says so without
    // forcing every caller to prove its buffer's provenance, and without a copy.
    const view = body as Uint8Array<ArrayBuffer>;
    return { factory: () => view, size: view.byteLength, replayable: true, stream: false };
  }
  if (body instanceof ArrayBuffer) {
    const view = new Uint8Array(body);
    return { factory: () => view, size: view.byteLength, replayable: true, stream: false };
  }
  if (typeof Blob !== "undefined" && body instanceof Blob) {
    return { factory: () => body, size: body.size, replayable: true, stream: false };
  }
  // A stream: one-shot, so retries are off and the length is only what the caller told us.
  return {
    factory: () => body as NonNullable<RequestInit["body"]>,
    size: explicitSize,
    replayable: false,
    stream: true,
  };
}

function totalFromContentRange(header: string | null): number | undefined {
  if (!header) return undefined;
  const total = header.split("/")[1];
  const parsed = Number(total);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function numberOrUndefined(raw: string | null): number | undefined {
  if (raw === null) return undefined;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : undefined;
}
