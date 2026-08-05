/**
 * HTTP transport for the CAVS Dedup API.
 *
 * Built on the global `fetch` and nothing else — no `node:` imports — so the same
 * bundle runs in Node 18+, in an edge runtime and in a browser. The data plane
 * streams: an object body is never buffered whole on its way up or down.
 *
 * Responsibilities:
 *  - Attach `Authorization: Bearer …` and the client's user agent.
 *  - Retry on 429 / 5xx / network errors with exponential backoff + jitter,
 *    honouring `Retry-After`.
 *  - Enforce a per-attempt timeout, and propagate external cancellation intact.
 *  - Map the `{ "error": { … } }` envelope onto a typed {@link DedupError}.
 *
 * The token never appears in a message, a log line or an error.
 */

import { DedupError, TemporaryServiceError, toDedupError } from "./errors.js";

/** Injectable fetch implementation (defaults to the global `fetch`). */
export type FetchLike = typeof fetch;

/** The body type `fetch` accepts, derived so the DOM lib is not required. */
export type HttpBody = NonNullable<RequestInit["body"]>;

/**
 * A factory producing a fresh body per attempt.
 *
 * Retrying a request means sending its body again, and a `ReadableStream` can only
 * be read once. Anything replayable (string, `Uint8Array`, `Blob`) should be handed
 * over as a factory so retries stay available; a one-shot stream must set
 * `retryable: false` instead, so a failed attempt surfaces rather than being retried
 * with an already-drained body.
 */
export type BodyFactory = () => HttpBody;

export interface HttpClientOptions {
  /** Hub base URL, e.g. `https://api.cavs.dev`. */
  baseUrl: string;
  /** Path the dedup API is mounted on (default `/api/v1/dedup`). */
  basePath?: string;
  /** A `cavs_…` service-account token, or a Firebase ID token from the console. */
  token: string;
  fetch?: FetchLike;
  /** Value for `User-Agent`/`X-CAVS-Client`. */
  userAgent?: string;
  /** Max retries on 429/5xx/network (default 4). Total attempts = maxRetries + 1. */
  maxRetries?: number;
  /** Per-attempt timeout in ms (default 30000). Streaming calls pass their own. */
  timeoutMs?: number;
  /** Base backoff in ms (default 200). Set to 0 in tests to remove delays. */
  retryBaseMs?: number;
  /** Cap on any single backoff or `Retry-After` wait in ms (default 30000). */
  maxBackoffMs?: number;
  /** Injectable sleep, for tests. */
  sleepImpl?: (ms: number) => Promise<void>;
}

export interface RequestOptions {
  method?: string;
  path: string;
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  /** Override the per-attempt timeout — restores of large objects need it. */
  timeoutMs?: number;
}

export interface RawRequestOptions extends Omit<RequestOptions, "body"> {
  bodyFactory?: BodyFactory;
  /**
   * Whether this request may be retried. Defaults to true, and MUST be false when
   * the body is a stream that cannot be recreated.
   */
  retryable?: boolean;
  /** Extra fetch init — `duplex: "half"` is required for a streamed request body. */
  init?: RequestInit;
}

const isRetryableStatus = (status: number): boolean => status === 429 || status >= 500;

export class HttpClient {
  private readonly baseUrl: string;
  private readonly basePath: string;
  private readonly token: string;
  private readonly fetchImpl: FetchLike;
  private readonly userAgent: string;
  readonly maxRetries: number;
  readonly timeoutMs: number;
  private readonly retryBaseMs: number;
  private readonly maxBackoffMs: number;
  private readonly sleepImpl: (ms: number) => Promise<void>;

  constructor(opts: HttpClientOptions) {
    this.baseUrl = opts.baseUrl.replace(/\/+$/, "");
    this.basePath = (opts.basePath ?? "/api/v1/dedup").replace(/\/+$/, "");
    this.token = opts.token;
    this.fetchImpl = opts.fetch ?? fetch;
    this.userAgent = opts.userAgent ?? "cavs-dedup-sdk";
    this.maxRetries = opts.maxRetries ?? 4;
    this.timeoutMs = opts.timeoutMs ?? 30_000;
    this.retryBaseMs = opts.retryBaseMs ?? 200;
    this.maxBackoffMs = opts.maxBackoffMs ?? 30_000;
    this.sleepImpl =
      opts.sleepImpl ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  private headers(extra?: Record<string, string>): Record<string, string> {
    return {
      Authorization: `Bearer ${this.token}`,
      Accept: "application/json",
      "X-CAVS-Client": this.userAgent,
      ...extra,
    };
  }

  /**
   * Build an absolute URL for a dedup path.
   *
   * Object keys go in the path and may contain slashes, which are meaningful and
   * must survive — the caller encodes segments, this only assembles.
   */
  url(path: string, query?: RequestOptions["query"]): string {
    const suffix = path.startsWith("/") ? path : `/${path}`;
    const full = new URL(this.baseUrl + this.basePath + suffix);
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined && value !== "") {
          full.searchParams.set(key, String(value));
        }
      }
    }
    return full.toString();
  }

  /** A JSON control-plane request, with retries and typed errors. */
  async requestJson<T = unknown>(opts: RequestOptions): Promise<T> {
    const headers = this.headers(opts.headers);
    let bodyFactory: BodyFactory | undefined;
    if (opts.body !== undefined) {
      const encoded = JSON.stringify(opts.body);
      bodyFactory = () => encoded;
      headers["Content-Type"] = "application/json";
    }
    const res = await this.execute(this.url(opts.path, opts.query), {
      method: opts.method ?? "GET",
      headers,
      bodyFactory,
      signal: opts.signal,
      timeoutMs: opts.timeoutMs,
    });
    return this.parseJson<T>(res);
  }

  /**
   * A data-plane request returning the raw `Response`, body unread.
   *
   * The caller owns the stream — this is how an object is uploaded and restored
   * without ever materialising it in memory.
   */
  async requestRaw(opts: RawRequestOptions): Promise<Response> {
    return this.execute(this.url(opts.path, opts.query), {
      method: opts.method ?? "GET",
      headers: this.headers(opts.headers),
      bodyFactory: opts.bodyFactory,
      signal: opts.signal,
      timeoutMs: opts.timeoutMs,
      retryable: opts.retryable,
      extraInit: opts.init,
    });
  }

  private async execute(
    url: string,
    req: {
      method: string;
      headers: Record<string, string>;
      bodyFactory?: BodyFactory;
      signal?: AbortSignal;
      timeoutMs?: number;
      retryable?: boolean;
      extraInit?: RequestInit;
    },
  ): Promise<Response> {
    const retryable = req.retryable !== false;
    const maxRetries = retryable ? this.maxRetries : 0;

    for (let attempt = 0; ; attempt++) {
      const armed = this.armSignal(req.signal, req.timeoutMs ?? this.timeoutMs);
      try {
        const init: RequestInit = {
          method: req.method,
          headers: req.headers,
          signal: armed.signal,
          ...req.extraInit,
        };
        if (req.bodyFactory) {
          init.body = req.bodyFactory();
        }

        const res = await this.fetchImpl(url, init);
        if (res.ok) {
          return res;
        }
        if (isRetryableStatus(res.status) && attempt < maxRetries) {
          const wait = this.retryAfterMs(res) ?? this.backoff(attempt);
          // Drain the body so the connection can be reused for the retry.
          await res.arrayBuffer().catch(() => undefined);
          armed.cleanup();
          await this.sleepImpl(wait);
          continue;
        }
        throw await this.toError(res);
      } catch (err) {
        // A caller's own cancellation propagates untouched — it is not a failure
        // to retry or to relabel.
        if (req.signal?.aborted) {
          armed.cleanup();
          throw req.signal.reason instanceof Error
            ? req.signal.reason
            : new DedupError("Request cancelled", { cause: req.signal.reason });
        }
        if (err instanceof DedupError) {
          armed.cleanup();
          throw err;
        }
        if (attempt < maxRetries) {
          armed.cleanup();
          await this.sleepImpl(this.backoff(attempt));
          continue;
        }
        armed.cleanup();
        const reason = armed.timedOut() ? "timed out" : "hit a network error";
        throw new TemporaryServiceError(
          `CAVS Dedup request ${reason} after ${attempt + 1} attempt(s)`,
          { cause: err },
        );
      } finally {
        armed.cleanup();
      }
    }
  }

  private armSignal(
    external: AbortSignal | undefined,
    timeoutMs: number,
  ): { signal: AbortSignal; cleanup: () => void; timedOut: () => boolean } {
    const controller = new AbortController();
    let didTimeout = false;
    const timer = setTimeout(() => {
      didTimeout = true;
      controller.abort(new Error("timeout"));
    }, timeoutMs);
    const onExternal = () => controller.abort(external?.reason);
    if (external) {
      if (external.aborted) {
        controller.abort(external.reason);
      } else {
        external.addEventListener("abort", onExternal);
      }
    }
    let done = false;
    const cleanup = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      external?.removeEventListener("abort", onExternal);
    };
    return { signal: controller.signal, cleanup, timedOut: () => didTimeout };
  }

  private backoff(attempt: number): number {
    const base = this.retryBaseMs * Math.pow(2, attempt);
    const jitter = Math.random() * this.retryBaseMs;
    return Math.min(base + jitter, this.maxBackoffMs);
  }

  private retryAfterMs(res: Response): number | undefined {
    const header = res.headers.get("retry-after");
    if (!header) return undefined;
    const seconds = Number(header);
    let ms: number;
    if (!Number.isNaN(seconds)) {
      ms = seconds * 1000;
    } else {
      const date = Date.parse(header);
      if (Number.isNaN(date)) return undefined;
      ms = date - Date.now();
    }
    return Math.min(Math.max(ms, 0), this.maxBackoffMs);
  }

  private async toError(res: Response): Promise<DedupError> {
    const requestId = res.headers.get("x-request-id") ?? undefined;
    const retryAfterMs = this.retryAfterMs(res);
    let body: unknown;
    try {
      const text = await res.text();
      body = text ? JSON.parse(text) : undefined;
    } catch {
      body = undefined;
    }
    return toDedupError(res.status, body, { requestId, retryAfterMs });
  }

  private async parseJson<T>(res: Response): Promise<T> {
    if (res.status === 204) {
      return undefined as T;
    }
    const text = await res.text();
    if (!text) {
      return undefined as T;
    }
    try {
      return JSON.parse(text) as T;
    } catch (err) {
      throw new DedupError("Failed to parse the CAVS Dedup response as JSON", { cause: err });
    }
  }
}
