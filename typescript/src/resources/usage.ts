/** Usage / dedup-stats resource (CONTRACT.md §4). */

import type { ClientContext } from "../client.js";
import { CAVSError } from "../errors.js";
import type { Usage } from "../types.js";

export class UsageResource {
  constructor(private readonly ctx: ClientContext) {}

  /** `GET /api/v1/organizations/{org}/usage`. */
  async get(opts: { org?: string; signal?: AbortSignal } = {}): Promise<Usage> {
    const org = opts.org ?? this.ctx.defaultOrg;
    if (!org) {
      throw new CAVSError("No organization specified for usage.get (pass { org } or set CAVS_ORG).");
    }
    return this.ctx.http.requestJson<Usage>({
      path: `/api/v1/organizations/${encodeURIComponent(org)}/usage`,
      signal: opts.signal,
    });
  }
}
