/**
 * The {@link CAVS} client — the entry point of the SDK.
 *
 * ```ts
 * import { CAVS } from "@bitlakelab/cavs-hub";
 * const client = CAVS.fromEnv();
 * const art = await client.artifacts.upload({ path: "./model", project: "vision-models",
 *   name: "resnet50", kind: "model", version: "1.4.0" });
 * await client.artifacts.download(art.reference, { dest: "./out" });
 * ```
 */

import { resolveToken } from "./auth.js";
import { CAVSError } from "./errors.js";
import { HttpClient, type FetchLike } from "./http.js";
import type { Me } from "./types.js";
import * as uri from "./uri.js";

import { ArtifactsResource } from "./resources/artifacts.js";
import { SnapshotsResource } from "./resources/snapshots.js";
import { ReleasesResource } from "./resources/releases.js";
import { RunsResource } from "./resources/runs.js";
import { LineageResource } from "./resources/lineage.js";
import { UsageResource } from "./resources/usage.js";
import { ServiceAccountsResource } from "./resources/serviceAccounts.js";

/**
 * The default control-plane base URL.
 *
 * The Hub is served from the main domain, not an `api.` subdomain: nginx proxies
 * `/api/` to the control plane, so `https://cavsnode.com/api/v1/…` is the API. This
 * used to default to `api.cavs.dev`, a hostname that has never had a DNS record —
 * anyone following the README without exporting `CAVS_API` got a name-resolution
 * failure rather than a usable client.
 */
export const DEFAULT_API = "https://cavsnode.com";

export interface CAVSOptions {
  /** Auth token. Falls back to `$CAVS_TOKEN`. */
  token?: string;
  /** Base URL of the CAVS Hub. Falls back to `$CAVS_API` then {@link DEFAULT_API}. */
  api?: string;
  /**
   * Default organization slug for org-scoped calls. Falls back to `$CAVS_ORG`.
   * Repository/upload/download calls do not require it (they key on the repo).
   */
  org?: string;
  /** Injectable `fetch` — makes the client trivial to mock in tests. */
  fetch?: FetchLike;
  /** Override the `X-CAVS-Integration` header (default `javascript-sdk`). */
  integration?: string;
  /** Override the `X-CAVS-Integration-Version` header. */
  integrationVersion?: string;
  /** Optional `X-CAVS-Run-ID` correlation id. */
  runId?: string;
  /** Per-attempt request timeout in ms (default 30000). */
  timeoutMs?: number;
  /** Max retries on 429/5xx/network (default 4). */
  maxRetries?: number;
  /** Called when the server sends `X-CAVS-Deprecation`. */
  onDeprecation?: (message: string) => void;
  /** Internal/testing knobs forwarded to the transport. */
  retryBaseMs?: number;
  sleepImpl?: (ms: number) => Promise<void>;
}

/** Context handed to each resource module. */
export interface ClientContext {
  http: HttpClient;
  defaultOrg?: string;
}

export class CAVS {
  readonly http: HttpClient;
  private readonly defaultOrg?: string;

  readonly artifacts: ArtifactsResource;
  readonly snapshots: SnapshotsResource;
  readonly releases: ReleasesResource;
  readonly runs: RunsResource;
  readonly lineage: LineageResource;
  readonly usage: UsageResource;
  readonly serviceAccounts: ServiceAccountsResource;

  constructor(options: CAVSOptions = {}) {
    const token = resolveToken(options.token);
    const api = (options.api ?? process.env.CAVS_API ?? DEFAULT_API).replace(/\/+$/, "");
    this.defaultOrg = options.org ?? process.env.CAVS_ORG;

    this.http = new HttpClient({
      baseUrl: api,
      token,
      fetch: options.fetch,
      telemetry: {
        integration: options.integration,
        integrationVersion: options.integrationVersion,
        runId: options.runId,
      },
      timeoutMs: options.timeoutMs,
      maxRetries: options.maxRetries,
      onDeprecation: options.onDeprecation,
      retryBaseMs: options.retryBaseMs,
      sleepImpl: options.sleepImpl,
    });

    const ctx: ClientContext = { http: this.http, defaultOrg: this.defaultOrg };
    this.artifacts = new ArtifactsResource(ctx);
    this.snapshots = new SnapshotsResource(ctx);
    this.releases = new ReleasesResource(ctx);
    this.runs = new RunsResource(ctx);
    this.lineage = new LineageResource(ctx);
    this.usage = new UsageResource(ctx);
    this.serviceAccounts = new ServiceAccountsResource(ctx);
  }

  /** Construct a client from the environment (`CAVS_TOKEN`, `CAVS_API`, `CAVS_ORG`). */
  static fromEnv(options: CAVSOptions = {}): CAVS {
    return new CAVS(options);
  }

  /** Resolve the org to use for org-scoped calls. */
  resolveOrg(explicit?: string): string {
    const org = explicit ?? this.defaultOrg;
    if (!org) {
      throw new CAVSError(
        "No organization specified. Pass { org } to the call or the constructor, or set CAVS_ORG.",
      );
    }
    return org;
  }

  /** `GET /api/v1/users/me` — the authenticated identity. */
  async me(signal?: AbortSignal): Promise<Me> {
    return this.http.requestJson<Me>({ path: "/api/v1/users/me", signal });
  }

  /** `GET /api/v1/search?q=` — cross-org search. */
  async search(q: string, signal?: AbortSignal): Promise<unknown> {
    return this.http.requestJson({ path: "/api/v1/search", query: { q }, signal });
  }

  /** `GET /api/v1/resolve?uri=` — resolve a `cavs://` reference to concrete objects. */
  async resolve(reference: string, signal?: AbortSignal): Promise<unknown> {
    // Validate the reference locally before hitting the server.
    uri.parse(reference);
    return this.http.requestJson({ path: "/api/v1/resolve", query: { uri: reference }, signal });
  }

  /** `GET /api/v1/organizations/{org}/repositories`. */
  async listRepositories(org?: string, signal?: AbortSignal): Promise<unknown> {
    const slug = this.resolveOrg(org);
    return this.http.requestJson({
      path: `/api/v1/organizations/${encodeURIComponent(slug)}/repositories`,
      signal,
    });
  }
}
