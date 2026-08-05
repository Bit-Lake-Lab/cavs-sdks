/**
 * Typed error hierarchy for the CAVS Dedup SDK.
 *
 * Every dedup endpoint fails through `httpx.Fail`, which renders one envelope:
 *
 *   { "error": { "code": "...", "message": "...", "request_id": "...", "details": {...} } }
 *
 * {@link toDedupError} maps an HTTP status + envelope onto the right subclass so
 * callers can branch on a type instead of a status number. Tokens are never
 * included in a message.
 */

export interface DedupErrorOptions {
  /** Machine-readable code from the server envelope. */
  code?: string;
  /** HTTP status, when the error came from a response. */
  status?: number;
  /** Server request id — quote this to support. */
  requestId?: string;
  /** Structured extras the server attached (plan limits, sizes, …). */
  details?: Record<string, unknown>;
  /** Underlying cause (network error, abort, …). */
  cause?: unknown;
  /** `Retry-After` translated to milliseconds, when the server sent one. */
  retryAfterMs?: number;
}

/** Base class for every error thrown by this SDK. */
export class DedupError extends Error {
  readonly code?: string;
  readonly status?: number;
  readonly requestId?: string;
  readonly details?: Record<string, unknown>;
  readonly retryAfterMs?: number;

  constructor(message: string, options: DedupErrorOptions = {}) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = new.target.name;
    this.code = options.code;
    this.status = options.status;
    this.requestId = options.requestId;
    this.details = options.details;
    this.retryAfterMs = options.retryAfterMs;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** 401 — no bearer token, or one the Hub rejected. */
export class AuthenticationError extends DedupError {}
/** 403 — authenticated, but the role/scope does not allow this. Also legal hold and retention. */
export class AuthorizationError extends DedupError {}
/** 404 — no such domain, namespace, object, version or manifest. */
export class NotFoundError extends DedupError {}
/**
 * 409 — a concurrent write to the same key lost the current-version race.
 * This one is safe to retry, which is exactly why the server does not call it a 400.
 */
export class ConflictError extends DedupError {}
/**
 * 402 — the plan says no: the object is over `max_object_size_bytes`, or the
 * monthly logical-ingest allowance is exhausted. `details` carries the limit.
 */
export class PlanLimitError extends DedupError {}
/** 429 — rate limited, including the chunk-existence probe budget. Honour {@link DedupError.retryAfterMs}. */
export class RateLimitError extends DedupError {}
/** 416 — the `Range` header asked for bytes outside the object. */
export class RangeNotSatisfiableError extends DedupError {}
/** 5xx, network failure or timeout — transient, and retried before you see it. */
export class TemporaryServiceError extends DedupError {}

interface ErrorEnvelope {
  error?: {
    code?: string;
    message?: string;
    request_id?: string;
    details?: Record<string, unknown>;
  };
}

/** Map an HTTP status + parsed envelope onto the right {@link DedupError} subclass. */
export function toDedupError(
  status: number,
  body: unknown,
  extra: { requestId?: string; retryAfterMs?: number } = {},
): DedupError {
  const envelope = (body ?? {}) as ErrorEnvelope;
  const code = envelope.error?.code;
  const message = envelope.error?.message ?? `CAVS Dedup request failed with status ${status}`;
  const opts: DedupErrorOptions = {
    code,
    status,
    // The body's request_id wins: the header is set by middleware, the body by
    // the handler that actually failed.
    requestId: envelope.error?.request_id ?? extra.requestId,
    details: envelope.error?.details,
    retryAfterMs: extra.retryAfterMs,
  };

  switch (status) {
    case 401:
      return new AuthenticationError(message, opts);
    case 403:
      return new AuthorizationError(message, opts);
    case 404:
      return new NotFoundError(message, opts);
    case 409:
      return new ConflictError(message, opts);
    case 402:
      return new PlanLimitError(message, opts);
    case 416:
      return new RangeNotSatisfiableError(message, opts);
    case 429:
      return new RateLimitError(message, opts);
    default:
      if (status >= 500) {
        return new TemporaryServiceError(message, opts);
      }
      return new DedupError(message, opts);
  }
}
