/**
 * Organization-scoped endpoints: the entitlement, the aggregate usage, and the
 * domains that belong to the org.
 */

import type { HttpClient } from "../http.js";
import type { CreateDomainInput, Domain, Entitlement, OrgUsage } from "../types.js";

export class OrganizationsResource {
  constructor(private readonly http: HttpClient) {}

  private base(orgId: string): string {
    return `/organizations/${encodeURIComponent(orgId)}`;
  }

  /**
   * `GET /organizations/{org}/entitlement`
   *
   * Whether this org may use dedup at all, and on which plan. Worth checking before
   * a write: the endpoints that cost money are gated on it, and a 402 halfway through
   * a batch is a worse way to find out.
   */
  async entitlement(orgId: string, signal?: AbortSignal): Promise<Entitlement> {
    return this.http.requestJson<Entitlement>({
      path: `${this.base(orgId)}/entitlement`,
      signal,
    });
  }

  /** `GET /organizations/{org}/usage` — period activity plus the current footprint. */
  async usage(
    orgId: string,
    opts: { since?: string; signal?: AbortSignal } = {},
  ): Promise<OrgUsage> {
    return this.http.requestJson<OrgUsage>({
      path: `${this.base(orgId)}/usage`,
      query: { since: opts.since },
      signal: opts.signal,
    });
  }

  /** `GET /organizations/{org}/domains` */
  async listDomains(orgId: string, signal?: AbortSignal): Promise<Domain[]> {
    const res = await this.http.requestJson<{ domains: Domain[] }>({
      path: `${this.base(orgId)}/domains`,
      signal,
    });
    return res.domains ?? [];
  }

  /**
   * `POST /organizations/{org}/domains`
   *
   * The chunker profile chosen here is permanent. Changing it later would silently
   * stop new content deduplicating against everything already stored, so the server
   * does not allow it and neither does this.
   */
  async createDomain(
    orgId: string,
    input: CreateDomainInput,
    signal?: AbortSignal,
  ): Promise<Domain> {
    return this.http.requestJson<Domain>({
      method: "POST",
      path: `${this.base(orgId)}/domains`,
      body: input,
      signal,
    });
  }
}
