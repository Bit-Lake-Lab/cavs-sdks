import "server-only";

import { CAVSDedup, DedupError } from "@bitlakelab/cav-dedup";

/**
 * The one place the token is read.
 *
 * `server-only` above is load-bearing: importing this from a client component is a
 * build error rather than a service-account key shipped to a browser. Everything the
 * UI does goes through a server action or a route handler for that reason.
 */

let cached: CAVSDedup | null = null;

export function dedup(): CAVSDedup {
  if (cached) return cached;

  const token = process.env.CAVS_TOKEN;
  if (!token) {
    throw new DedupError(
      "CAVS_TOKEN is not set. Copy .env.example to .env.local and put a service-account token in it.",
    );
  }

  cached = new CAVSDedup({
    token,
    baseUrl: process.env.CAVS_API ?? "https://cavsnode.com",
    basePath: process.env.CAVS_DEDUP_BASE_PATH ?? "/api/v1/dedup",
    organizationId: process.env.CAVS_ORG,
    userAgent: "cavs-dedup-playground",
    // A restore or a large ingest outlives the SDK's 30s default.
    timeoutMs: 120_000,
  });
  return cached;
}

/** The configured organization, or a message that says exactly what to set. */
export function orgId(): string {
  const org = process.env.CAVS_ORG;
  if (!org) {
    throw new DedupError("CAVS_ORG is not set. Put your organization id in .env.local.");
  }
  return org;
}

export function isConfigured(): boolean {
  return Boolean(process.env.CAVS_TOKEN && process.env.CAVS_ORG);
}

/**
 * Turn any thrown value into something safe to render.
 *
 * A {@link DedupError} already carries a server message written for a human, plus a
 * request id worth quoting to support. Anything else is reduced to its message —
 * never the whole object, which could be carrying request headers.
 */
export function describeError(err: unknown): { message: string; code?: string; requestId?: string } {
  if (err instanceof DedupError) {
    return { message: err.message, code: err.code, requestId: err.requestId };
  }
  if (err instanceof Error) {
    return { message: err.message };
  }
  return { message: "Something went wrong." };
}
