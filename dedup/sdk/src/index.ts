/**
 * `@bitlakelab/dedup-sdk` — the official TypeScript SDK for the CAVS Deduplication
 * Service.
 *
 * It speaks the same `/api/v1/dedup` API the console uses, covering the control
 * plane (domains, namespaces, packs, indexes, GC, keys, S3 credentials, exports)
 * and the data plane the console never exposed: put, get, head, delete and version
 * objects.
 */

export { CAVSDedup, DEFAULT_API, DEFAULT_BASE_PATH } from "./client.js";
export type { DedupClientOptions } from "./client.js";

export { HttpClient } from "./http.js";
export type { FetchLike, HttpClientOptions, RequestOptions } from "./http.js";

export {
  DedupError,
  AuthenticationError,
  AuthorizationError,
  NotFoundError,
  ConflictError,
  PlanLimitError,
  RateLimitError,
  RangeNotSatisfiableError,
  TemporaryServiceError,
  toDedupError,
} from "./errors.js";
export type { DedupErrorOptions } from "./errors.js";

export { CatalogResource } from "./resources/catalog.js";
export { OrganizationsResource } from "./resources/organizations.js";
export { DomainsResource } from "./resources/domains.js";
export type { DeleteDomainOptions } from "./resources/domains.js";
export { NamespacesResource } from "./resources/namespaces.js";
export { ObjectsResource } from "./resources/objects.js";
export type {
  ObjectBody,
  PutObjectOptions,
  GetObjectOptions,
  HeadObjectOptions,
  DeleteObjectOptions,
  ListObjectsOptions,
} from "./resources/objects.js";

export * from "./types.js";

/** The package version, reported in `X-CAVS-Client`. */
export const VERSION = "0.3.0";
