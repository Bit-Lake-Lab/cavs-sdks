/**
 * Telemetry headers sent on every request (CONTRACT.md §7).
 *
 *   User-Agent: cavs-node/<version>
 *   X-CAVS-Client: javascript-sdk
 *   X-CAVS-Integration: <javascript-sdk by default; integrations override>
 *   X-CAVS-Integration-Version: <version>
 *   X-CAVS-Run-ID: <optional correlation id>
 */

/** The SDK version, embedded in the User-Agent and integration-version headers. */
export const VERSION = "0.1.0";

/** Client identifier reported to the server. */
export const CLIENT_ID = "javascript-sdk";

export interface TelemetryOptions {
  /** Integration id; defaults to {@link CLIENT_ID}. Integrations built on top override it. */
  integration?: string;
  /** Version of the integration; defaults to the SDK {@link VERSION}. */
  integrationVersion?: string;
  /** Optional run / correlation id, surfaced as `X-CAVS-Run-ID`. */
  runId?: string;
}

/** Build the telemetry headers for a request. */
export function telemetryHeaders(opts: TelemetryOptions = {}): Record<string, string> {
  const headers: Record<string, string> = {
    "User-Agent": `cavs-node/${VERSION}`,
    "X-CAVS-Client": CLIENT_ID,
    "X-CAVS-Integration": opts.integration ?? CLIENT_ID,
    "X-CAVS-Integration-Version": opts.integrationVersion ?? VERSION,
  };
  if (opts.runId) {
    headers["X-CAVS-Run-ID"] = opts.runId;
  }
  return headers;
}
