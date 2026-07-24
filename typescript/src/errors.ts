/**
 * Typed error hierarchy for the CAVS SDK.
 *
 * The server returns errors using the envelope described in CONTRACT.md §8:
 *
 *   { "error": { "code": "quota_exceeded", "message": "human readable" } }
 *
 * {@link toCAVSError} maps an HTTP status + envelope to the correct subclass.
 * All errors extend {@link CAVSError}. Tokens and presigned URLs are NEVER
 * included in error messages (CONTRACT.md §2).
 */

export interface CAVSErrorOptions {
  /** Machine-readable error code from the server envelope. */
  code?: string;
  /** HTTP status code, when the error originated from a response. */
  status?: number;
  /** Server-supplied request id (from `X-Request-Id`/`X-CAVS-Request-Id`), if any. */
  requestId?: string;
  /** Underlying cause (e.g. a network error). */
  cause?: unknown;
  /** Retry-After hint in milliseconds, when the server supplied one. */
  retryAfterMs?: number;
}

/** Base class for every error thrown by the SDK. */
export class CAVSError extends Error {
  readonly code?: string;
  readonly status?: number;
  readonly requestId?: string;
  readonly retryAfterMs?: number;

  constructor(message: string, options: CAVSErrorOptions = {}) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = new.target.name;
    this.code = options.code;
    this.status = options.status;
    this.requestId = options.requestId;
    this.retryAfterMs = options.retryAfterMs;
    // Restore prototype chain when compiled down to ES5-ish targets.
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** 401 — the token is missing, malformed or rejected. */
export class AuthenticationError extends CAVSError {}
/** 403 — the token is valid but not permitted to perform the action. */
export class AuthorizationError extends CAVSError {}
/** 404 — the requested resource does not exist. */
export class NotFoundError extends CAVSError {}
/** 409 — the request conflicts with the current state of the resource. */
export class ConflictError extends CAVSError {}
/** 429 — rate limited. Honour {@link CAVSError.retryAfterMs}. */
export class RateLimitError extends CAVSError {}
/** 413 / 402 — a storage/billing quota has been exceeded. */
export class QuotaExceededError extends CAVSError {}
/** A downloaded object's sha256 did not match its oid. */
export class ChecksumError extends CAVSError {}
/** The upload data-plane transfer failed. */
export class UploadError extends CAVSError {}
/** The download data-plane transfer failed. */
export class DownloadError extends CAVSError {}
/** 5xx / network / timeout — a transient failure that is retried. */
export class TemporaryServiceError extends CAVSError {}

interface ErrorEnvelope {
  error?: { code?: string; message?: string };
}

/**
 * Map an HTTP status code and (optional) parsed error envelope to the correct
 * {@link CAVSError} subclass.
 */
export function toCAVSError(
  status: number,
  body: unknown,
  extra: { requestId?: string; retryAfterMs?: number } = {},
): CAVSError {
  const envelope = (body ?? {}) as ErrorEnvelope;
  const code = envelope.error?.code;
  const message = envelope.error?.message ?? `CAVS request failed with status ${status}`;
  const opts: CAVSErrorOptions = {
    code,
    status,
    requestId: extra.requestId,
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
    case 413:
      return new QuotaExceededError(message, opts);
    case 429:
      return new RateLimitError(message, opts);
    case 426:
      // Version unsupported → base CAVSError carrying the deprecation message.
      return new CAVSError(message, opts);
    default:
      if (status >= 500) {
        return new TemporaryServiceError(message, opts);
      }
      // quota_exceeded can also arrive with a non-standard status.
      if (code === "quota_exceeded") {
        return new QuotaExceededError(message, opts);
      }
      return new CAVSError(message, opts);
  }
}
