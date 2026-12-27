/**
 * `@bitlakelab/cavs-hub` — the official TypeScript/JavaScript SDK for CAVS Hub.
 *
 * See CONTRACT.md for the canonical wire contract this package implements.
 */

export { CAVS, DEFAULT_API } from "./client.js";
export type { CAVSOptions, ClientContext } from "./client.js";

export {
  CAVSError,
  AuthenticationError,
  AuthorizationError,
  NotFoundError,
  ConflictError,
  RateLimitError,
  QuotaExceededError,
  ChecksumError,
  UploadError,
  DownloadError,
  TemporaryServiceError,
} from "./errors.js";
export type { CAVSErrorOptions } from "./errors.js";

export * as uri from "./uri.js";
export { InvalidURIError } from "./uri.js";
export type { ParsedURI } from "./uri.js";

export { sha256File } from "./transfer.js";

export { VERSION } from "./telemetry.js";

export type {
  UploadOptions,
  DownloadOptions,
} from "./resources/artifacts.js";
export type { CreateSnapshotOptions } from "./resources/snapshots.js";
export type {
  CreateRunOptions,
  UpdateRunOptions,
  RunArtifact,
} from "./resources/runs.js";
export type { AddEdgeOptions } from "./resources/lineage.js";
export type { CreateServiceAccountOptions } from "./resources/serviceAccounts.js";

export type {
  Me,
  Org,
  Repo,
  Artifact,
  ArtifactVersion,
  ArtifactFile,
  UploadResult,
  UploadedFile,
  DownloadResult,
  DownloadedFile,
  Snapshot,
  Release,
  Run,
  LineageEdge,
  LineageGraph,
  Usage,
  ServiceAccount,
  ServiceAccountKey,
  ProgressEvent,
  ProgressCallback,
} from "./types.js";
