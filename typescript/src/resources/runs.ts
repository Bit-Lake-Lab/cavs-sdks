/** Runs resource (CONTRACT.md §4 — runs & lineage). `project` is a repo slug/id. */

import type { ClientContext } from "../client.js";
import type { Run } from "../types.js";

export interface CreateRunOptions {
  name: string;
  system: string;
  externalId?: string;
  gitCommit?: string;
  pipeline?: string;
  environment?: string;
  status?: string;
  metadata?: Record<string, unknown>;
  idempotencyKey?: string;
  signal?: AbortSignal;
}

export interface UpdateRunOptions {
  status?: string;
  endedAt?: string;
  metadata?: Record<string, unknown>;
  idempotencyKey?: string;
  signal?: AbortSignal;
}

/** An artifact association to record on a run (creates lineage edges). */
export interface RunArtifact {
  oid?: string;
  reference?: string;
  role: "input" | "output";
  [key: string]: unknown;
}

export class RunsResource {
  constructor(private readonly ctx: ClientContext) {}

  private base(project: string): string {
    return `/api/v1/repositories/${encodeURIComponent(project)}/runs`;
  }

  /** `POST /api/v1/repositories/{repo}/runs`. */
  async create(project: string, opts: CreateRunOptions): Promise<Run> {
    return this.ctx.http.requestJson<Run>({
      method: "POST",
      path: this.base(project),
      idempotencyKey: opts.idempotencyKey,
      body: {
        name: opts.name,
        system: opts.system,
        external_id: opts.externalId,
        git_commit: opts.gitCommit,
        pipeline: opts.pipeline,
        environment: opts.environment,
        status: opts.status,
        metadata: opts.metadata ?? {},
      },
      signal: opts.signal,
    });
  }

  /** `GET /api/v1/repositories/{repo}/runs`. */
  async list(project: string, signal?: AbortSignal): Promise<Run[]> {
    return this.ctx.http.requestJson<Run[]>({ path: this.base(project), signal });
  }

  /** `GET /api/v1/repositories/{repo}/runs/{run}`. */
  async get(project: string, runId: string, signal?: AbortSignal): Promise<Run> {
    return this.ctx.http.requestJson<Run>({
      path: `${this.base(project)}/${encodeURIComponent(runId)}`,
      signal,
    });
  }

  /** `PATCH /api/v1/repositories/{repo}/runs/{run}`. */
  async update(project: string, runId: string, opts: UpdateRunOptions): Promise<Run> {
    return this.ctx.http.requestJson<Run>({
      method: "PATCH",
      path: `${this.base(project)}/${encodeURIComponent(runId)}`,
      idempotencyKey: opts.idempotencyKey,
      body: { status: opts.status, ended_at: opts.endedAt, metadata: opts.metadata },
      signal: opts.signal,
    });
  }

  /** `POST /api/v1/repositories/{repo}/runs/{run}/artifacts` — record lineage. */
  async addArtifacts(
    project: string,
    runId: string,
    artifacts: RunArtifact[],
    opts: { idempotencyKey?: string; signal?: AbortSignal } = {},
  ): Promise<unknown> {
    return this.ctx.http.requestJson({
      method: "POST",
      path: `${this.base(project)}/${encodeURIComponent(runId)}/artifacts`,
      idempotencyKey: opts.idempotencyKey,
      body: { artifacts },
      signal: opts.signal,
    });
  }
}
