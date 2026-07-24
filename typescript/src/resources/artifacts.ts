/**
 * Artifacts resource — the upload/download data plane plus artifact discovery
 * (CONTRACT.md §4, §5).
 *
 * `project` is an alias for `repository`: the caller passes `project` (a repo
 * slug or id) and it is used directly as `{repo}` in the repository-scoped
 * endpoints. `org` is only needed for org-scoped listing.
 */

import { randomUUID } from "node:crypto";

import type { ClientContext } from "../client.js";
import { CAVSError, UploadError } from "../errors.js";
import type { BodyInit } from "../http.js";
import {
  countingReadStream,
  downloadToFile,
  prepareUpload,
  type LocalFile,
} from "../transfer.js";
import type {
  Artifact,
  ArtifactVersion,
  DownloadResult,
  DownloadedFile,
  ProgressCallback,
  UploadResult,
  UploadedFile,
} from "../types.js";
import * as uri from "../uri.js";

export interface UploadOptions {
  /** Local file or directory to upload. */
  path: string;
  /** Project (repository slug or id) to upload into. */
  project: string;
  /** Artifact name. */
  name: string;
  /** Artifact kind (e.g. `model`, `dataset`, `game-build`). */
  kind: string;
  /** Logical version tag. */
  version: string;
  /** Arbitrary metadata attached to the version. */
  metadata?: Record<string, unknown>;
  /** Organization slug (only recorded; defaults to the client's org). */
  org?: string;
  /** Stable idempotency key; a deterministic one is derived when omitted. */
  idempotencyKey?: string;
  /** Progress callback (hashing + upload phases). */
  onProgress?: ProgressCallback;
  /** Cancellation signal. */
  signal?: AbortSignal;
}

export interface DownloadOptions {
  /** Destination directory. */
  dest: string;
  /** Organization slug override (defaults to the reference's org). */
  org?: string;
  /** Progress callback (download phase). */
  onProgress?: ProgressCallback;
  /** Cancellation signal. */
  signal?: AbortSignal;
}

interface CreateSessionResponse {
  session_id?: string;
  id?: string;
}

interface ObjectAuthEntry {
  oid: string;
  upload_url?: string;
  exists?: boolean;
  error?: string;
}

interface FinalizeResponse {
  artifact_id: string;
  artifact_reference?: string;
  reference?: string;
  version: string;
  sha256: string;
  logical_bytes?: number;
  physical_bytes?: number;
  deduplicated_bytes?: number;
  deduplication_ratio?: number;
}

interface DownloadAuthEntry {
  oid: string;
  download_url?: string;
  error?: string;
}

interface ResolveResponse {
  repository?: string;
  repository_id?: string;
  repo?: string;
  artifact_id?: string;
  reference?: string;
  version?: string;
  files?: Array<{ path: string; oid: string; size?: number }>;
}

export class ArtifactsResource {
  constructor(private readonly ctx: ClientContext) {}

  /** `GET /api/v1/artifacts/{id}`. */
  async get(artifactId: string, signal?: AbortSignal): Promise<Artifact> {
    return this.ctx.http.requestJson<Artifact>({
      path: `/api/v1/artifacts/${encodeURIComponent(artifactId)}`,
      signal,
    });
  }

  /** `GET /api/v1/artifacts/{id}/versions`. */
  async versions(artifactId: string, signal?: AbortSignal): Promise<ArtifactVersion[]> {
    return this.ctx.http.requestJson<ArtifactVersion[]>({
      path: `/api/v1/artifacts/${encodeURIComponent(artifactId)}/versions`,
      signal,
    });
  }

  /** `GET /api/v1/organizations/{org}/artifacts`. */
  async list(
    opts: { org?: string; limit?: number; type?: string; q?: string; signal?: AbortSignal } = {},
  ): Promise<Artifact[]> {
    const org = opts.org ?? this.ctx.defaultOrg;
    if (!org) {
      throw new CAVSError("No organization specified for artifacts.list (pass { org } or set CAVS_ORG).");
    }
    return this.ctx.http.requestJson<Artifact[]>({
      path: `/api/v1/organizations/${encodeURIComponent(org)}/artifacts`,
      query: { limit: opts.limit, type: opts.type, q: opts.q },
      signal: opts.signal,
    });
  }

  /**
   * Upload a file or directory as a new artifact version, following the
   * choreography in CONTRACT.md §5. Streams every object; skips objects that
   * already exist (dedup); resumable because step 3 re-reports `exists`.
   */
  async upload(opts: UploadOptions): Promise<UploadResult> {
    const repo = opts.project;
    // 1. Hash all files (streamed). Fails fast on bad paths before any request.
    const files = await prepareUpload(opts.path, {
      signal: opts.signal,
      onProgress: opts.onProgress,
    });
    if (files.length === 0) {
      throw new UploadError(`Nothing to upload: ${opts.path} contains no files`);
    }

    const idempotencyKey =
      opts.idempotencyKey ?? `upload:${repo}:${opts.kind}:${opts.name}:${opts.version}`;
    const repoPath = `/api/v1/repositories/${encodeURIComponent(repo)}`;

    // 2. Open the upload session.
    const session = await this.ctx.http.requestJson<CreateSessionResponse>({
      method: "POST",
      path: `${repoPath}/uploads`,
      idempotencyKey,
      body: { expected_objects: files.length },
      signal: opts.signal,
    });
    const sessionId = session.session_id ?? session.id;
    if (!sessionId) {
      throw new UploadError("Upload session response did not include a session id");
    }
    const sessionPath = `${repoPath}/uploads/${encodeURIComponent(sessionId)}`;

    // 3. Authorize objects (dedup: exists === true means skip the PUT).
    const uniqueObjects = dedupeObjects(files);
    const authResults = await this.ctx.http.requestJson<ObjectAuthEntry[]>({
      method: "POST",
      path: `${sessionPath}/objects`,
      body: { objects: uniqueObjects.map((f) => ({ oid: f.oid, size: f.size })) },
      signal: opts.signal,
    });
    const authByOid = new Map(authResults.map((r) => [r.oid, r]));

    // 4 + 5. Upload each object needing it, then complete.
    const uploaded: UploadedFile[] = [];
    const doneOids = new Set<string>();
    for (const file of files) {
      const entry = authByOid.get(file.oid);
      if (!entry) {
        throw new UploadError(`Server did not return an authorization for oid ${file.oid}`);
      }
      if (entry.error) {
        throw new UploadError(`Upload rejected for ${file.relPath}: ${entry.error}`);
      }

      const deduplicated = entry.exists === true;
      if (!deduplicated && !doneOids.has(file.oid)) {
        if (!entry.upload_url) {
          throw new UploadError(`Missing upload URL for ${file.relPath}`);
        }
        await this.putObject(entry.upload_url, file, opts);
        await this.ctx.http.requestJson({
          method: "POST",
          path: `${sessionPath}/objects/${encodeURIComponent(file.oid)}/complete`,
          body: { size: file.size },
          signal: opts.signal,
        });
      }
      doneOids.add(file.oid);
      uploaded.push({
        path: file.relPath,
        oid: file.oid,
        size: file.size,
        deduplicated,
      });
    }

    // 6. Finalize → artifact version + dedup stats.
    const finalize = await this.ctx.http.requestJson<FinalizeResponse>({
      method: "POST",
      path: `${sessionPath}/finalize`,
      idempotencyKey: `${idempotencyKey}:finalize`,
      body: {
        name: opts.name,
        kind: opts.kind,
        version: opts.version,
        metadata: opts.metadata ?? {},
        files: files.map((f) => ({ path: f.relPath, oid: f.oid, size: f.size })),
      },
      signal: opts.signal,
    });

    const logical = finalize.logical_bytes ?? files.reduce((n, f) => n + f.size, 0);
    return {
      artifactId: finalize.artifact_id,
      reference:
        finalize.artifact_reference ??
        finalize.reference ??
        uri.format({
          org: opts.org ?? this.ctx.defaultOrg ?? "org",
          project: opts.project,
          kind: opts.kind,
          name: opts.name,
          version: opts.version,
        }),
      version: finalize.version,
      sha256: finalize.sha256,
      logicalBytes: logical,
      physicalBytes: finalize.physical_bytes ?? logical,
      deduplicatedBytes: finalize.deduplicated_bytes ?? 0,
      deduplicationRatio: finalize.deduplication_ratio ?? 0,
      files: uploaded,
    };
  }

  private async putObject(
    uploadUrl: string,
    file: LocalFile,
    opts: UploadOptions,
  ): Promise<void> {
    const res = await this.ctx.http.sendStream(uploadUrl, {
      method: "PUT",
      headers: { "Content-Length": String(file.size) },
      bodyFactory: () =>
        countingReadStream(file.absPath, (bytes) => {
          this.reportUpload(file, bytes, opts);
        }) as unknown as BodyInit,
      init: { duplex: "half" } as RequestInit,
      signal: opts.signal,
    });
    if (!res.ok) {
      throw new UploadError(
        `Presigned upload failed for ${file.relPath} (status ${res.status})`,
        { status: res.status },
      );
    }
  }

  private reportUpload(file: LocalFile, bytes: number, opts: UploadOptions): void {
    if (!opts.onProgress) return;
    const state = (this.uploadProgress ??= new Map());
    const loaded = (state.get(file.oid) ?? 0) + bytes;
    state.set(file.oid, loaded);
    opts.onProgress({ phase: "upload", path: file.relPath, loaded, total: file.size });
  }
  private uploadProgress?: Map<string, number>;

  /**
   * Download an artifact by its `cavs://` reference into `opts.dest`, verifying
   * each object's sha256 and writing atomically (CONTRACT.md §5).
   */
  async download(reference: string, opts: DownloadOptions): Promise<DownloadResult> {
    // Validates the reference (throws InvalidURIError on malformed input).
    uri.parse(reference);

    const resolved = await this.ctx.http.requestJson<ResolveResponse>({
      path: "/api/v1/resolve",
      query: { uri: reference },
      signal: opts.signal,
    });

    const repo = resolved.repository ?? resolved.repository_id ?? resolved.repo;
    if (!repo) {
      throw new CAVSError("Resolve response did not include a repository for the reference");
    }
    const files = resolved.files ?? [];
    if (files.length === 0) {
      throw new CAVSError(`No files found for reference ${reference}`);
    }

    const oids = [...new Set(files.map((f) => f.oid))];
    const auth = await this.ctx.http.requestJson<DownloadAuthEntry[]>({
      method: "POST",
      path: `/api/v1/repositories/${encodeURIComponent(repo)}/downloads/authorize`,
      body: { oids },
      signal: opts.signal,
    });
    const urlByOid = new Map(auth.map((a) => [a.oid, a]));

    const results: DownloadedFile[] = [];
    for (const file of files) {
      const entry = urlByOid.get(file.oid);
      if (!entry || entry.error || !entry.download_url) {
        throw new CAVSError(
          `Download authorization failed for ${file.path}${entry?.error ? `: ${entry.error}` : ""}`,
        );
      }
      const res = await this.ctx.http.openStream(entry.download_url, { signal: opts.signal });
      const written = await downloadToFile(res.body, {
        destDir: opts.dest,
        relPath: file.path,
        oid: file.oid,
        size: file.size,
        onProgress: opts.onProgress,
        signal: opts.signal,
      });
      results.push(written);
    }

    return { dest: opts.dest, files: results };
  }
}

function dedupeObjects(files: LocalFile[]): LocalFile[] {
  const seen = new Set<string>();
  const out: LocalFile[] = [];
  for (const f of files) {
    if (!seen.has(f.oid)) {
      seen.add(f.oid);
      out.push(f);
    }
  }
  return out;
}

// Ensure randomUUID stays importable for callers deriving keys elsewhere.
export const _uuid = randomUUID;
