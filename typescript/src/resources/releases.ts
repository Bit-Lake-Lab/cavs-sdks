/** Releases resource (CONTRACT.md §4). `project` is a repository slug/id. */

import type { ClientContext } from "../client.js";
import type { Release } from "../types.js";

export class ReleasesResource {
  constructor(private readonly ctx: ClientContext) {}

  /** `GET /api/v1/repositories/{repo}/releases`. */
  async list(project: string, signal?: AbortSignal): Promise<Release[]> {
    return this.ctx.http.requestJson<Release[]>({
      path: `/api/v1/repositories/${encodeURIComponent(project)}/releases`,
      signal,
    });
  }

  /** `GET /api/v1/repositories/{repo}/releases/{tag}`. */
  async get(project: string, tag: string, signal?: AbortSignal): Promise<Release> {
    return this.ctx.http.requestJson<Release>({
      path: `/api/v1/repositories/${encodeURIComponent(project)}/releases/${encodeURIComponent(tag)}`,
      signal,
    });
  }
}
