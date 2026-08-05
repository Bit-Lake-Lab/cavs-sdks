/**
 * Domains — the deduplication boundary.
 *
 * A domain is where chunks are shared, which makes it the unit of almost everything
 * else: the pack catalog, the index generations, garbage collection, the encryption
 * keys, the S3 credentials and the bill. Content deduplicates within a domain and
 * never across one, which is what keeps one tenant from learning what another stored.
 */

import type { HttpClient } from "../http.js";
import type {
  CreateCredentialInput,
  CreateExportInput,
  CredentialCreated,
  CredentialList,
  Domain,
  DomainUsage,
  ExportRow,
  GCRun,
  IndexGeneration,
  KeyGeneration,
  Namespace,
  CreateNamespaceInput,
  Pack,
  ProofChallenge,
  TenantExport,
  UpdateDomainInput,
  UsageSeriesPoint,
} from "../types.js";

export interface DeleteDomainOptions {
  /**
   * Delete without a verified copy.
   *
   * The server refuses with 409 `export_required` unless the domain has a complete,
   * verified export, because once garbage collection releases the chunks the data
   * cannot be reconstructed outside CAVS. Passing this skips that check — it is the
   * "yes, I understand there is no copy" flag, not a convenience.
   */
  force?: boolean;
  signal?: AbortSignal;
}

export class DomainsResource {
  constructor(private readonly http: HttpClient) {}

  private base(id: string): string {
    return `/domains/${encodeURIComponent(id)}`;
  }

  /** `GET /domains/{id}` */
  async get(id: string, signal?: AbortSignal): Promise<Domain> {
    return this.http.requestJson<Domain>({ path: this.base(id), signal });
  }

  /** `PATCH /domains/{id}` — only the fields that are safe to change on live data. */
  async update(id: string, input: UpdateDomainInput, signal?: AbortSignal): Promise<Domain> {
    return this.http.requestJson<Domain>({
      method: "PATCH",
      path: this.base(id),
      body: input,
      signal,
    });
  }

  /** `DELETE /domains/{id}` — see {@link DeleteDomainOptions.force}. */
  async delete(id: string, opts: DeleteDomainOptions = {}): Promise<{ status?: string }> {
    return this.http.requestJson<{ status?: string }>({
      method: "DELETE",
      path: this.base(id),
      query: { force: opts.force ? "true" : undefined },
      signal: opts.signal,
    });
  }

  /**
   * `GET /domains/{id}/usage` — the period's activity, the live catalog, the read
   * amplification behind it and the chunker advice that follows from both.
   */
  async usage(id: string, opts: { since?: string; signal?: AbortSignal } = {}): Promise<DomainUsage> {
    return this.http.requestJson<DomainUsage>({
      path: `${this.base(id)}/usage`,
      query: { since: opts.since },
      signal: opts.signal,
    });
  }

  /** `GET /domains/{id}/usage/series` — daily points, for charting. */
  async usageSeries(
    id: string,
    opts: { since?: string; signal?: AbortSignal } = {},
  ): Promise<UsageSeriesPoint[]> {
    const res = await this.http.requestJson<{ series: UsageSeriesPoint[] }>({
      path: `${this.base(id)}/usage/series`,
      query: { since: opts.since },
      signal: opts.signal,
    });
    return res.series ?? [];
  }

  // --- namespaces ----------------------------------------------------------

  /** `GET /domains/{id}/namespaces` */
  async listNamespaces(id: string, signal?: AbortSignal): Promise<Namespace[]> {
    const res = await this.http.requestJson<{ namespaces: Namespace[] }>({
      path: `${this.base(id)}/namespaces`,
      signal,
    });
    return res.namespaces ?? [];
  }

  /** `POST /domains/{id}/namespaces` */
  async createNamespace(
    id: string,
    input: CreateNamespaceInput,
    signal?: AbortSignal,
  ): Promise<Namespace> {
    return this.http.requestJson<Namespace>({
      method: "POST",
      path: `${this.base(id)}/namespaces`,
      body: input,
      signal,
    });
  }

  // --- physical storage ----------------------------------------------------

  /** `GET /domains/{id}/packs` — the containers chunks actually live in. */
  async listPacks(
    id: string,
    opts: { limit?: number; skip?: number; signal?: AbortSignal } = {},
  ): Promise<Pack[]> {
    const res = await this.http.requestJson<{ packs: Pack[] }>({
      path: `${this.base(id)}/packs`,
      query: { limit: opts.limit, skip: opts.skip },
      signal: opts.signal,
    });
    return res.packs ?? [];
  }

  /** `GET /domains/{id}/uploads` — upload sessions, open and finished. */
  async listUploads(
    id: string,
    opts: { status?: string; limit?: number; signal?: AbortSignal } = {},
  ): Promise<unknown[]> {
    const res = await this.http.requestJson<{ uploads: unknown[] }>({
      path: `${this.base(id)}/uploads`,
      query: { status: opts.status, limit: opts.limit },
      signal: opts.signal,
    });
    return res.uploads ?? [];
  }

  // --- index generations ---------------------------------------------------

  /** `GET /domains/{id}/indexes` */
  async listIndexes(id: string, signal?: AbortSignal): Promise<IndexGeneration[]> {
    const res = await this.http.requestJson<{ generations: IndexGeneration[] }>({
      path: `${this.base(id)}/indexes`,
      signal,
    });
    return res.generations ?? [];
  }

  /** `GET /domains/{id}/indexes/{generation}` */
  async getIndex(id: string, generation: number, signal?: AbortSignal): Promise<IndexGeneration> {
    return this.http.requestJson<IndexGeneration>({
      path: `${this.base(id)}/indexes/${generation}`,
      signal,
    });
  }

  /** `POST /domains/{id}/indexes` — seal a new immutable index generation. */
  async publishIndex(id: string, signal?: AbortSignal): Promise<IndexGeneration> {
    return this.http.requestJson<IndexGeneration>({
      method: "POST",
      path: `${this.base(id)}/indexes`,
      signal,
    });
  }

  // --- garbage collection --------------------------------------------------

  /** `GET /domains/{id}/gc/runs` */
  async listGCRuns(
    id: string,
    opts: { limit?: number; signal?: AbortSignal } = {},
  ): Promise<GCRun[]> {
    const res = await this.http.requestJson<{ runs: GCRun[] }>({
      path: `${this.base(id)}/gc/runs`,
      query: { limit: opts.limit },
      signal: opts.signal,
    });
    return res.runs ?? [];
  }

  /** `GET /domains/{id}/gc/runs/{runId}` */
  async getGCRun(id: string, runId: string, signal?: AbortSignal): Promise<GCRun> {
    return this.http.requestJson<GCRun>({
      path: `${this.base(id)}/gc/runs/${encodeURIComponent(runId)}`,
      signal,
    });
  }

  /**
   * `POST /domains/{id}/gc/runs` — start a collection.
   *
   * `dryRun` defaults to true here for the same reason it does on the server:
   * collection deletes data and compaction spends real money, so the destructive
   * version has to be asked for.
   */
  async startGC(
    id: string,
    opts: { dryRun?: boolean; compact?: boolean; signal?: AbortSignal } = {},
  ): Promise<GCRun> {
    return this.http.requestJson<GCRun>({
      method: "POST",
      path: `${this.base(id)}/gc/runs`,
      body: { dry_run: opts.dryRun ?? true, compact: opts.compact ?? false },
      signal: opts.signal,
    });
  }

  // --- encryption keys -----------------------------------------------------

  /** `GET /domains/{id}/keys` */
  async listKeys(id: string, signal?: AbortSignal): Promise<KeyGeneration[]> {
    const res = await this.http.requestJson<{ key_generations: KeyGeneration[] }>({
      path: `${this.base(id)}/keys`,
      signal,
    });
    return res.key_generations ?? [];
  }

  /** `POST /domains/{id}/keys:rotate` */
  async rotateKeys(
    id: string,
    mode: "wrapping" | "data",
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    return this.http.requestJson<Record<string, unknown>>({
      method: "POST",
      path: `${this.base(id)}/keys:rotate`,
      body: { mode },
      signal,
    });
  }

  // --- S3 gateway credentials ----------------------------------------------

  /** `GET /domains/{id}/credentials` — with the endpoints this deployment answers on. */
  async listCredentials(id: string, signal?: AbortSignal): Promise<CredentialList> {
    return this.http.requestJson<CredentialList>({
      path: `${this.base(id)}/credentials`,
      signal,
    });
  }

  /**
   * `POST /domains/{id}/credentials`
   *
   * The secret comes back exactly once, in this response, and is never readable
   * again. Store it before you discard the result.
   */
  async createCredential(
    id: string,
    input: CreateCredentialInput,
    signal?: AbortSignal,
  ): Promise<CredentialCreated> {
    return this.http.requestJson<CredentialCreated>({
      method: "POST",
      path: `${this.base(id)}/credentials`,
      body: input,
      signal,
    });
  }

  /** `DELETE /domains/{id}/credentials/{credentialId}` */
  async revokeCredential(
    id: string,
    credentialId: string,
    signal?: AbortSignal,
  ): Promise<{ revoked: boolean }> {
    return this.http.requestJson<{ revoked: boolean }>({
      method: "DELETE",
      path: `${this.base(id)}/credentials/${encodeURIComponent(credentialId)}`,
      signal,
    });
  }

  // --- tenant export: the way out ------------------------------------------

  /** `GET /domains/{id}/exports` — each with whether it is a usable copy and what it cost. */
  async listExports(id: string, signal?: AbortSignal): Promise<ExportRow[]> {
    const res = await this.http.requestJson<{ exports: ExportRow[] }>({
      path: `${this.base(id)}/exports`,
      signal,
    });
    return res.exports ?? [];
  }

  /**
   * `POST /domains/{id}/exports`
   *
   * A dry run prices the export without moving anything, which is the sensible way
   * to find out what a real one would cost.
   */
  async createExport(
    id: string,
    input: CreateExportInput,
    signal?: AbortSignal,
  ): Promise<TenantExport> {
    return this.http.requestJson<TenantExport>({
      method: "POST",
      path: `${this.base(id)}/exports`,
      body: input,
      signal,
    });
  }

  /** `GET /domains/{id}/exports/{exportId}` */
  async getExport(id: string, exportId: string, signal?: AbortSignal): Promise<TenantExport> {
    return this.http.requestJson<TenantExport>({
      path: `${this.base(id)}/exports/${encodeURIComponent(exportId)}`,
      signal,
    });
  }

  /** `POST /domains/{id}/exports/{exportId}:cancel` */
  async cancelExport(
    id: string,
    exportId: string,
    signal?: AbortSignal,
  ): Promise<{ export: TenantExport }> {
    return this.http.requestJson<{ export: TenantExport }>({
      method: "POST",
      path: `${this.base(id)}/exports/${encodeURIComponent(exportId)}:cancel`,
      body: {},
      signal,
    });
  }

  // --- proof of ownership --------------------------------------------------

  /**
   * `POST /domains/{id}/proofs/challenges`
   *
   * Asks the server to prove-me-you-have-it before a client is allowed to claim an
   * existing chunk. Not required inside an organization's own domain, where a tenant
   * is only ever told about content it already holds.
   */
  async issueProof(
    id: string,
    input: { chunk_hash: string; upload_id?: string },
    signal?: AbortSignal,
  ): Promise<ProofChallenge> {
    return this.http.requestJson<ProofChallenge>({
      method: "POST",
      path: `${this.base(id)}/proofs/challenges`,
      body: input,
      signal,
    });
  }

  /** `POST /domains/{id}/proofs/{challengeId}:verify` */
  async verifyProof(
    id: string,
    challengeId: string,
    digest: string,
    signal?: AbortSignal,
  ): Promise<{ verified: boolean }> {
    return this.http.requestJson<{ verified: boolean }>({
      method: "POST",
      path: `${this.base(id)}/proofs/${encodeURIComponent(challengeId)}:verify`,
      body: { digest },
      signal,
    });
  }
}
