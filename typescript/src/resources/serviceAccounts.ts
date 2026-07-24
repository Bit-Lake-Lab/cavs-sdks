/** Service accounts resource (org admin, CONTRACT.md §4). */

import type { ClientContext } from "../client.js";
import { CAVSError } from "../errors.js";
import type { ServiceAccount, ServiceAccountKey } from "../types.js";

export interface CreateServiceAccountOptions {
  name: string;
  description?: string;
  scopes?: string[];
  repositoryIds?: string[];
  environment?: string;
  org?: string;
  signal?: AbortSignal;
}

export class ServiceAccountsResource {
  constructor(private readonly ctx: ClientContext) {}

  private org(explicit?: string): string {
    const org = explicit ?? this.ctx.defaultOrg;
    if (!org) {
      throw new CAVSError("No organization specified (pass { org } or set CAVS_ORG).");
    }
    return org;
  }

  private base(org?: string): string {
    return `/api/v1/organizations/${encodeURIComponent(this.org(org))}/service-accounts`;
  }

  /** `GET …/service-accounts`. */
  async list(opts: { org?: string; signal?: AbortSignal } = {}): Promise<ServiceAccount[]> {
    return this.ctx.http.requestJson<ServiceAccount[]>({ path: this.base(opts.org), signal: opts.signal });
  }

  /** `POST …/service-accounts`. */
  async create(opts: CreateServiceAccountOptions): Promise<ServiceAccount> {
    return this.ctx.http.requestJson<ServiceAccount>({
      method: "POST",
      path: this.base(opts.org),
      body: {
        name: opts.name,
        description: opts.description,
        scopes: opts.scopes,
        repository_ids: opts.repositoryIds,
        environment: opts.environment,
      },
      signal: opts.signal,
    });
  }

  /** `PATCH …/service-accounts/{id}` — enable/disable, edit scopes/repos. */
  async update(
    id: string,
    patch: { disabled?: boolean; scopes?: string[]; repositoryIds?: string[] },
    opts: { org?: string; signal?: AbortSignal } = {},
  ): Promise<ServiceAccount> {
    return this.ctx.http.requestJson<ServiceAccount>({
      method: "PATCH",
      path: `${this.base(opts.org)}/${encodeURIComponent(id)}`,
      body: {
        disabled: patch.disabled,
        scopes: patch.scopes,
        repository_ids: patch.repositoryIds,
      },
      signal: opts.signal,
    });
  }

  /** `DELETE …/service-accounts/{id}`. */
  async delete(id: string, opts: { org?: string; signal?: AbortSignal } = {}): Promise<void> {
    await this.ctx.http.requestJson({
      method: "DELETE",
      path: `${this.base(opts.org)}/${encodeURIComponent(id)}`,
      signal: opts.signal,
    });
  }

  /** `POST …/service-accounts/{id}/keys` — the secret is returned once. */
  async createKey(id: string, opts: { org?: string; signal?: AbortSignal } = {}): Promise<ServiceAccountKey> {
    return this.ctx.http.requestJson<ServiceAccountKey>({
      method: "POST",
      path: `${this.base(opts.org)}/${encodeURIComponent(id)}/keys`,
      signal: opts.signal,
    });
  }

  /** `POST …/service-accounts/{id}/keys/{key}/rotate`. */
  async rotateKey(
    id: string,
    keyId: string,
    opts: { org?: string; signal?: AbortSignal } = {},
  ): Promise<ServiceAccountKey> {
    return this.ctx.http.requestJson<ServiceAccountKey>({
      method: "POST",
      path: `${this.base(opts.org)}/${encodeURIComponent(id)}/keys/${encodeURIComponent(keyId)}/rotate`,
      signal: opts.signal,
    });
  }

  /** `DELETE …/service-accounts/{id}/keys/{key}`. */
  async deleteKey(
    id: string,
    keyId: string,
    opts: { org?: string; signal?: AbortSignal } = {},
  ): Promise<void> {
    await this.ctx.http.requestJson({
      method: "DELETE",
      path: `${this.base(opts.org)}/${encodeURIComponent(id)}/keys/${encodeURIComponent(keyId)}`,
      signal: opts.signal,
    });
  }
}
