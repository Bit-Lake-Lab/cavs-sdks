/** Snapshots resource (CONTRACT.md §4). `project` is a repository slug/id. */

import type { ClientContext } from "../client.js";
import type { Snapshot } from "../types.js";

export interface CreateSnapshotOptions {
  message?: string;
  metadata?: Record<string, unknown>;
  idempotencyKey?: string;
  signal?: AbortSignal;
}

export class SnapshotsResource {
  constructor(private readonly ctx: ClientContext) {}

  /** `GET /api/v1/repositories/{repo}/snapshots`. */
  async list(project: string, signal?: AbortSignal): Promise<Snapshot[]> {
    return this.ctx.http.requestJson<Snapshot[]>({
      path: `/api/v1/repositories/${encodeURIComponent(project)}/snapshots`,
      signal,
    });
  }

  /** `POST /api/v1/repositories/{repo}/snapshots`. */
  async create(project: string, opts: CreateSnapshotOptions = {}): Promise<Snapshot> {
    return this.ctx.http.requestJson<Snapshot>({
      method: "POST",
      path: `/api/v1/repositories/${encodeURIComponent(project)}/snapshots`,
      idempotencyKey: opts.idempotencyKey,
      body: { message: opts.message, metadata: opts.metadata ?? {} },
      signal: opts.signal,
    });
  }
}
