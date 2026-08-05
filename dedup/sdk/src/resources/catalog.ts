/**
 * The public catalogue: services, plans and chunker profiles.
 *
 * These three answer without a caller — the pricing page renders all of them before
 * anyone has signed in. The SDK still sends its token when it has one; the server
 * simply does not require it here.
 */

import type { HttpClient } from "../http.js";
import type { ChunkerProfile, Plan, ProfilesResponse, Service } from "../types.js";

export class CatalogResource {
  constructor(private readonly http: HttpClient) {}

  /** `GET /services` */
  async services(signal?: AbortSignal): Promise<Service[]> {
    const res = await this.http.requestJson<{ services: Service[] }>({
      path: "/services",
      signal,
    });
    return res.services ?? [];
  }

  /** `GET /plans` */
  async plans(signal?: AbortSignal): Promise<Plan[]> {
    const res = await this.http.requestJson<{ plans: Plan[] }>({ path: "/plans", signal });
    return res.plans ?? [];
  }

  /**
   * `GET /profiles` — the chunker profiles a domain can be created with, plus the
   * algorithm and hash behind them.
   */
  async profiles(signal?: AbortSignal): Promise<ProfilesResponse> {
    return this.http.requestJson<ProfilesResponse>({ path: "/profiles", signal });
  }

  /** Just the profile list, for the common case of filling a picker. */
  async profileList(signal?: AbortSignal): Promise<ChunkerProfile[]> {
    const res = await this.profiles(signal);
    return res.profiles ?? [];
  }
}
