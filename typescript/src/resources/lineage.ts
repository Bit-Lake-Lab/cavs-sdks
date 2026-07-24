/** Lineage graph resource (CONTRACT.md §4). `project` is a repository slug/id. */

import type { ClientContext } from "../client.js";
import type { LineageEdge, LineageGraph } from "../types.js";

export interface AddEdgeOptions {
  fromType: string;
  fromKey: string;
  toType: string;
  toKey: string;
  relation: string;
  metadata?: Record<string, unknown>;
  idempotencyKey?: string;
  signal?: AbortSignal;
}

export class LineageResource {
  constructor(private readonly ctx: ClientContext) {}

  /** `GET /api/v1/repositories/{repo}/graph`. */
  async graph(project: string, signal?: AbortSignal): Promise<LineageGraph> {
    return this.ctx.http.requestJson<LineageGraph>({
      path: `/api/v1/repositories/${encodeURIComponent(project)}/graph`,
      signal,
    });
  }

  /** `POST /api/v1/repositories/{repo}/graph/edges`. */
  async addEdge(project: string, opts: AddEdgeOptions): Promise<LineageEdge> {
    return this.ctx.http.requestJson<LineageEdge>({
      method: "POST",
      path: `/api/v1/repositories/${encodeURIComponent(project)}/graph/edges`,
      idempotencyKey: opts.idempotencyKey,
      body: {
        from_type: opts.fromType,
        from_key: opts.fromKey,
        to_type: opts.toType,
        to_key: opts.toKey,
        relation: opts.relation,
        metadata: opts.metadata ?? {},
      },
      signal: opts.signal,
    });
  }
}
