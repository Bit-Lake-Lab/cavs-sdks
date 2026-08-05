/**
 * Namespaces — the logical buckets inside a domain.
 *
 * A namespace is a naming and versioning boundary, not a deduplication one: two
 * namespaces in the same domain still share chunks. Creating one is how you separate
 * a bucket, a repository or an asset library without giving up the reuse between them.
 */

import type { HttpClient } from "../http.js";
import type { NamespaceDetail, Namespace, UpdateNamespaceInput } from "../types.js";

export class NamespacesResource {
  constructor(private readonly http: HttpClient) {}

  private base(id: string): string {
    return `/namespaces/${encodeURIComponent(id)}`;
  }

  /** `GET /namespaces/{id}` — the namespace plus its live object count. */
  async get(id: string, signal?: AbortSignal): Promise<NamespaceDetail> {
    return this.http.requestJson<NamespaceDetail>({ path: this.base(id), signal });
  }

  /**
   * `PATCH /namespaces/{id}`
   *
   * Turning versioning on changes what a delete means: from then on a delete writes
   * a marker and the history survives, instead of removing the key outright.
   */
  async update(
    id: string,
    input: UpdateNamespaceInput,
    signal?: AbortSignal,
  ): Promise<Namespace> {
    return this.http.requestJson<Namespace>({
      method: "PATCH",
      path: this.base(id),
      body: input,
      signal,
    });
  }

  /**
   * `DELETE /namespaces/{id}`
   *
   * Returns 202: the namespace is marked deleting and its objects stay until garbage
   * collection releases their chunks — which it will only do for chunks nothing else
   * in the domain references.
   */
  async delete(
    id: string,
    signal?: AbortSignal,
  ): Promise<{ status: string; note: string }> {
    return this.http.requestJson<{ status: string; note: string }>({
      method: "DELETE",
      path: this.base(id),
      signal,
    });
  }
}
