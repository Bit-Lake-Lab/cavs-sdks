/**
 * HTTP transport built on the global `fetch` (CONTRACT.md §7, §8).
 *
 * Responsibilities:
 *  - Attach auth + telemetry headers and an optional Idempotency-Key.
 *  - Retry <= `maxRetries` times on 429 / 5xx / network errors with exponential
 *    backoff + jitter, honouring `Retry-After` (capped ~30s).
 *  - Enforce a request timeout via AbortController and propagate external
 *    cancellation.
 *  - Bound redirects (<= 5).
 *  - Map the server error envelope to a typed {@link CAVSError}.
 *  - Never log tokens or presigned URLs.
 */

import { CAVSError, TemporaryServiceError, toCAVSError } from "./errors.js";
import { telemetryHeaders, type TelemetryOptions } from "./telemetry.js";

/** Injectable fetch implementation (defaults to the global `fetch`). */
export type FetchLike = typeof fetch;

/** The request-body type accepted by `fetch` (derived to avoid needing the DOM lib). */
export type BodyInit = NonNullable<RequestInit["body"]>;

/** A no-arg factory that produces a fresh request body — required so streamed
 * bodies can be rewound and resent on retry. */
export type BodyFactory = () => BodyInit;

export interface HttpClientOptions {
  baseUrl: string;
  token: string;
  fetch?: FetchLike;
  telemetry?: TelemetryOptions;
  /** Max retries on 429/5xx/network (default 4). Total attempts = maxRetries + 1. */
  maxRetries?: number;
  /** Max redirects to follow (default 5). */
  maxRedirects?: number;
  /** Per-attempt timeout in ms (default 30000). */
  timeoutMs?: number;
  /** Base backoff in ms (default 200). Set to 0 in tests to disable delays. */
  retryBaseMs?: number;
  /** Cap on any single backoff/Retry-After wait in ms (default 30000). */
  maxBackoffMs?: number;
  /** Called (never throws) when the server sends `X-CAVS-Deprecation`. */
  onDeprecation?: (message: string) => void;
  /** Injectable sleep (for tests). */
  sleepImpl?: (ms: number) => Promise<void>;
}

export interface RequestOptions {
  method?: string;
  path: string;
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  headers?: Record<string, string>;
  idempotencyKey?: string;
  signal?: AbortSignal;
}

const RETRYABLE_STATUS = (status: number) => status === 429 || status >= 500;

export class HttpClient {
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly fetchImpl: FetchLike;
  private readonly telemetry: TelemetryOptions;
  readonly maxRetries: number;
  readonly maxRedirects: number;
  readonly timeoutMs: number;
  private readonly retryBaseMs: number;
  private readonly maxBackoffMs: number;
  private readonly onDeprecation: (message: string) => void;
  private readonly sleepImpl: (ms: number) => Promise<void>;

  constructor(opts: HttpClientOptions) {
    this.baseUrl = opts.baseUrl.replace(/\/+$/, "");
    this.token = opts.token;
    this.fetchImpl = opts.fetch ?? fetch;
    this.telemetry = opts.telemetry ?? {};
    this.maxRetries = opts.maxRetries ?? 4;
    this.maxRedirects = opts.maxRedirects ?? 5;
    this.timeoutMs = opts.timeoutMs ?? 30_000;
    this.retryBaseMs = opts.retryBaseMs ?? 200;
    this.maxBackoffMs = opts.maxBackoffMs ?? 30_000;
    this.onDeprecation =
      opts.onDeprecation ??
      ((message: string) => {
        console.warn(`[cavs] deprecation: ${message}`);
      });
    this.sleepImpl =
      opts.sleepImpl ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  /** Build the standard header set for a control-plane request. */
  private baseHeaders(extra?: Record<string, string>): Record<string, string> {
    return {
      Authorization: `Bearer ${this.token}`,
      Accept: "application/json",
      ...telemetryHeaders(this.telemetry),
      ...extra,
    };
  }

  private buildUrl(path: string, query?: RequestOptions["query"]): string {
    const suffix = path.startsWith("/") ? path : `/${path}`;
    const full = new URL(this.baseUrl + suffix);
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined) {
          full.searchParams.set(key, String(value));
        }
      }
    }
    return full.toString();
  }

  /** Perform a JSON control-plane request with retries and typed errors. */
  async requestJson<T = unknown>(opts: RequestOptions): Promise<T> {
    const method = opts.method ?? "GET";
    const url = this.buildUrl(opts.path, opts.query);
    const headers = this.baseHeaders(opts.headers);
    let body: BodyInit | undefined;
    if (opts.body !== undefined) {
      body = JSON.stringify(opts.body);
      headers["Content-Type"] = "application/json";
    }
    if (opts.idempotencyKey) {
      headers["Idempotency-Key"] = opts.idempotencyKey;
    }

    const res = await this.executeWithRetry(url, { method, headers, body }, opts.signal);
    return this.parseJson<T>(res);
  }

  /**
   * Send a request whose body is a (possibly streamed) factory, retrying with a
   * fresh body each attempt. Used for presigned PUT uploads. Returns the raw
   * Response. Presigned URLs must never be logged.
   */
  async sendStream(
    url: string,
    opts: {
      method: string;
      bodyFactory: BodyFactory;
      headers?: Record<string, string>;
      signal?: AbortSignal;
      /** Extra fetch init (e.g. `duplex: "half"`). */
      init?: RequestInit;
    },
  ): Promise<Response> {
    return this.executeWithRetry(
      url,
      {
        method: opts.method,
        headers: opts.headers ?? {},
        bodyFactory: opts.bodyFactory,
        extraInit: opts.init,
      },
      opts.signal,
      /* isDataPlane */ true,
    );
  }

  /** Open a streaming GET (presigned download). Returns the raw Response. */
  async openStream(url: string, opts: { signal?: AbortSignal } = {}): Promise<Response> {
    return this.executeWithRetry(
      url,
      { method: "GET", headers: {} },
      opts.signal,
      /* isDataPlane */ true,
    );
  }

  private async executeWithRetry(
    url: string,
    req: {
      method: string;
      headers: Record<string, string>;
      body?: BodyInit;
      bodyFactory?: BodyFactory;
      extraInit?: RequestInit;
    },
    externalSignal?: AbortSignal,
    isDataPlane = false,
  ): Promise<Response> {
    let lastError: unknown;
    for (let attempt = 0; ; attempt++) {
      const { signal, cleanup, timedOut } = this.armSignal(externalSignal);
      try {
        const body = req.bodyFactory ? req.bodyFactory() : req.body;
        const init: RequestInit = {
          method: req.method,
          headers: req.headers,
          signal,
          ...req.extraInit,
        };
        if (body !== undefined) {
          init.body = body;
        }
        const res = await this.fetchWithRedirects(url, init);

        if (!isDataPlane) {
          const dep = res.headers.get("x-cavs-deprecation");
          if (dep) {
            this.safeDeprecation(dep);
          }
        }

        if (res.ok) {
          return res;
        }

        if (RETRYABLE_STATUS(res.status) && attempt < this.maxRetries) {
          const wait = this.retryAfterMs(res) ?? this.backoff(attempt);
          cleanup();
          await this.sleepImpl(wait);
          continue;
        }

        throw await this.toError(res);
      } catch (err) {
        // A genuine user cancellation must propagate untouched.
        if (externalSignal?.aborted) {
          cleanup();
          throw externalSignal.reason instanceof Error
            ? externalSignal.reason
            : new CAVSError("Request cancelled", { cause: externalSignal.reason });
        }
        // A typed CAVSError from a non-retryable status: rethrow.
        if (err instanceof CAVSError) {
          cleanup();
          throw err;
        }
        // Otherwise: network error or timeout — retryable.
        lastError = err;
        if (attempt < this.maxRetries) {
          cleanup();
          await this.sleepImpl(this.backoff(attempt));
          continue;
        }
        cleanup();
        const reason = timedOut() ? "request timed out" : "network error";
        throw new TemporaryServiceError(`CAVS ${reason} after ${attempt + 1} attempt(s)`, {
          cause: err,
        });
      } finally {
        cleanup();
      }
    }
    // Unreachable, but keeps the type checker happy.
    throw new TemporaryServiceError("CAVS request failed", { cause: lastError });
  }

  /** Follow redirects manually, bounded by {@link maxRedirects}. */
  private async fetchWithRedirects(url: string, init: RequestInit): Promise<Response> {
    let current = url;
    for (let i = 0; i <= this.maxRedirects; i++) {
      const res = await this.fetchImpl(current, { ...init, redirect: "manual" });
      const location = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && location) {
        if (i === this.maxRedirects) {
          throw new TemporaryServiceError(
            `Too many redirects (>${this.maxRedirects})`,
            { status: res.status },
          );
        }
        current = new URL(location, current).toString();
        continue;
      }
      return res;
    }
    // Unreachable.
    throw new TemporaryServiceError("Redirect handling failed");
  }

  private armSignal(external?: AbortSignal): {
    signal: AbortSignal;
    cleanup: () => void;
    timedOut: () => boolean;
  } {
    const controller = new AbortController();
    let didTimeout = false;
    const timer = setTimeout(() => {
      didTimeout = true;
      controller.abort(new Error("timeout"));
    }, this.timeoutMs);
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
    const asInt = Number(header);
    let ms: number;
    if (!Number.isNaN(asInt)) {
      ms = asInt * 1000;
    } else {
      const date = Date.parse(header);
      if (Number.isNaN(date)) return undefined;
      ms = date - Date.now();
    }
    if (ms < 0) ms = 0;
    return Math.min(ms, this.maxBackoffMs);
  }

  private safeDeprecation(message: string): void {
    try {
      this.onDeprecation(message);
    } catch {
      // Deprecation surfacing must never break a request.
    }
  }

  private async toError(res: Response): Promise<CAVSError> {
    const requestId =
      res.headers.get("x-request-id") ?? res.headers.get("x-cavs-request-id") ?? undefined;
    const retryAfterMs = this.retryAfterMs(res);
    let body: unknown;
    try {
      const text = await res.text();
      body = text ? JSON.parse(text) : undefined;
    } catch {
      body = undefined;
    }
    return toCAVSError(res.status, body, { requestId, retryAfterMs });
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
      throw new CAVSError("Failed to parse CAVS response as JSON", { cause: err });
    }
  }
}
