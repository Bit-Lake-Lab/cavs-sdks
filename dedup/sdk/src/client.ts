/**
 * The CAVS Dedup client.
 *
 * Nothing here imports from `node:`. The transport is the global `fetch` and the
 * data plane is Web Streams, so the same build runs on Node 18+, on an edge runtime
 * and in a browser — though a browser should not be holding a service-account token,
 * and the playground in this repo proxies through the server for exactly that reason.
 */

import { HttpClient, type FetchLike } from "./http.js";
import { DedupError } from "./errors.js";
import { CatalogResource } from "./resources/catalog.js";
import { DomainsResource } from "./resources/domains.js";
import { NamespacesResource } from "./resources/namespaces.js";
import { OrganizationsResource } from "./resources/organizations.js";
import { ObjectsResource, batchCheck } from "./resources/objects.js";
import type { BatchCheckChunk, BatchCheckResult } from "./types.js";

/**
 * Default Hub host, overridable with `CAVS_API`.
 *
 * The main domain, not an `api.` subdomain — nginx proxies `/api/` to the control
 * plane. The previous default, `api.cavs.dev`, has never resolved.
 */
export const DEFAULT_API = "https://cavsnode.com";
/** Where the dedup service is mounted on the Hub. */
export const DEFAULT_BASE_PATH = "/api/v1/dedup";

export interface DedupClientOptions {
  /** A `cavs_…` service-account token, or a console ID token. */
  token: string;
  /** Hub base URL. Defaults to {@link DEFAULT_API}. */
  baseUrl?: string;
  /** Mount path of the dedup API. Defaults to {@link DEFAULT_BASE_PATH}. */
  basePath?: string;
  /** Organization used when a call does not name one. */
  organizationId?: string;
  /** Injectable fetch — for tests, or for a runtime with its own. */
  fetch?: FetchLike;
  /** Identifies this client in `X-CAVS-Client`. */
  userAgent?: string;
  maxRetries?: number;
  timeoutMs?: number;
  retryBaseMs?: number;
  maxBackoffMs?: number;
  sleepImpl?: (ms: number) => Promise<void>;
}

export class CAVSDedup {
  readonly http: HttpClient;
  /** The organization used when a call omits one. */
  readonly organizationId?: string;

  /** Public catalogue: services, plans, chunker profiles. */
  readonly catalog: CatalogResource;
  /** Entitlement, aggregate usage, and the org's domains. */
  readonly organizations: OrganizationsResource;
  /** Domains: usage, packs, indexes, GC, keys, credentials, exports, proofs. */
  readonly domains: DomainsResource;
  /** Namespaces: the logical buckets inside a domain. */
  readonly namespaces: NamespacesResource;
  /** Objects: put, get, head, delete, list, versions. */
  readonly objects: ObjectsResource;

  constructor(opts: DedupClientOptions) {
    if (!opts.token) {
      throw new DedupError("A CAVS token is required (set CAVS_TOKEN or pass { token }).");
    }
    this.organizationId = opts.organizationId;
    this.http = new HttpClient({
      baseUrl: opts.baseUrl ?? DEFAULT_API,
      basePath: opts.basePath ?? DEFAULT_BASE_PATH,
      token: opts.token,
      fetch: opts.fetch,
      userAgent: opts.userAgent,
      maxRetries: opts.maxRetries,
      timeoutMs: opts.timeoutMs,
      retryBaseMs: opts.retryBaseMs,
      maxBackoffMs: opts.maxBackoffMs,
      sleepImpl: opts.sleepImpl,
    });

    this.catalog = new CatalogResource(this.http);
    this.organizations = new OrganizationsResource(this.http);
    this.domains = new DomainsResource(this.http);
    this.namespaces = new NamespacesResource(this.http);
    this.objects = new ObjectsResource(this.http);
  }

  /**
   * Build a client from the environment:
   *
   *   CAVS_TOKEN  — required
   *   CAVS_API    — Hub base URL     (default https://cavsnode.com)
   *   CAVS_ORG    — default org id
   *   CAVS_DEDUP_BASE_PATH — mount path (default /api/v1/dedup)
   *
   * Throws rather than returning a client that would 401 on its first call.
   */
  static fromEnv(overrides: Partial<DedupClientOptions> = {}): CAVSDedup {
    const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
      ?.env ?? {};
    const token = overrides.token ?? env.CAVS_TOKEN;
    if (!token) {
      throw new DedupError("CAVS_TOKEN is not set.");
    }
    return new CAVSDedup({
      ...overrides,
      token,
      baseUrl: overrides.baseUrl ?? env.CAVS_API ?? DEFAULT_API,
      basePath: overrides.basePath ?? env.CAVS_DEDUP_BASE_PATH ?? DEFAULT_BASE_PATH,
      organizationId: overrides.organizationId ?? env.CAVS_ORG,
    });
  }

  /** The organization for a call, or a clear error instead of a confusing 404. */
  requireOrg(explicit?: string): string {
    const org = explicit ?? this.organizationId;
    if (!org) {
      throw new DedupError(
        "No organization specified — pass one, or set CAVS_ORG / { organizationId }.",
      );
    }
    return org;
  }

  /**
   * Ask which chunks the domain already holds.
   *
   * This is what makes client-side deduplication possible: hash locally, ask, and
   * upload only what comes back `upload-required`.
   */
  async batchCheck(
    domainId: string,
    chunks: BatchCheckChunk[],
    signal?: AbortSignal,
  ): Promise<BatchCheckResult> {
    return batchCheck(this.http, domainId, chunks, signal);
  }
}
