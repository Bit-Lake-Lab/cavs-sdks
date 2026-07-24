/**
 * Public type definitions for the CAVS SDK.
 *
 * Wire responses use snake_case; the SDK surfaces camelCase. The resource
 * modules perform the mapping. Fields marked optional may be absent depending on
 * the endpoint and server version.
 */

/** Result of `GET /api/v1/users/me`. */
export interface Me {
  id: string;
  email?: string;
  name?: string;
  /** Organizations the caller belongs to. */
  organizations?: Org[];
  /** Present when the token is a service account. */
  serviceAccount?: { id: string; name?: string; org?: string };
}

/** An organization. */
export interface Org {
  id: string;
  slug: string;
  name?: string;
}

/** A repository (a "project"). */
export interface Repo {
  id: string;
  slug: string;
  name?: string;
  org?: string;
  generation?: number;
}

/** An artifact (a named, versioned bundle of objects). */
export interface Artifact {
  id: string;
  name: string;
  kind: string;
  project?: string;
  org?: string;
  reference?: string;
  latestVersion?: string;
  metadata?: Record<string, unknown>;
}

/** One version of an artifact. */
export interface ArtifactVersion {
  version: string;
  sha256: string;
  reference?: string;
  createdAt?: string;
  metadata?: Record<string, unknown>;
  files?: ArtifactFile[];
}

/** A single stored object within an artifact version. */
export interface ArtifactFile {
  path: string;
  oid: string;
  size: number;
}

/** Dedup + identity result returned by a completed upload (finalize). */
export interface UploadResult {
  artifactId: string;
  /** Canonical `cavs://` reference for the created version. */
  reference: string;
  version: string;
  /** sha256 of the artifact (its manifest / root oid). */
  sha256: string;
  logicalBytes: number;
  physicalBytes: number;
  deduplicatedBytes: number;
  deduplicationRatio: number;
  /** Per-file breakdown of what was uploaded vs. deduplicated. */
  files: UploadedFile[];
}

/** Per-object upload outcome. */
export interface UploadedFile {
  path: string;
  oid: string;
  size: number;
  /** `true` when the object already existed server-side and the PUT was skipped. */
  deduplicated: boolean;
}

/** Result of a completed download. */
export interface DownloadResult {
  /** Destination directory the files were written to. */
  dest: string;
  files: DownloadedFile[];
}

/** Per-object download outcome. */
export interface DownloadedFile {
  path: string;
  oid: string;
  size: number;
}

/** A repository snapshot. */
export interface Snapshot {
  id: string;
  generation?: number;
  createdAt?: string;
  message?: string;
  metadata?: Record<string, unknown>;
}

/** A named release. */
export interface Release {
  tag: string;
  snapshotId?: string;
  createdAt?: string;
  notes?: string;
  metadata?: Record<string, unknown>;
}

/** A pipeline run. */
export interface Run {
  id: string;
  status?: string;
  name?: string;
  createdAt?: string;
  updatedAt?: string;
  metadata?: Record<string, unknown>;
}

/** A lineage edge between two nodes in the artifact graph. */
export interface LineageEdge {
  id?: string;
  from: string;
  to: string;
  relation?: string;
  metadata?: Record<string, unknown>;
}

/** The lineage graph for a repository. */
export interface LineageGraph {
  nodes: Array<Record<string, unknown>>;
  edges: LineageEdge[];
}

/** Usage / billing snapshot for an org. */
export interface Usage {
  org?: string;
  logicalBytes?: number;
  physicalBytes?: number;
  deduplicatedBytes?: number;
  deduplicationRatio?: number;
  artifactCount?: number;
  [key: string]: unknown;
}

/** A service account. */
export interface ServiceAccount {
  id: string;
  name: string;
  org?: string;
  disabled?: boolean;
  createdAt?: string;
}

/** A service-account API key. The `secret` is only returned once, on creation/rotation. */
export interface ServiceAccountKey {
  id: string;
  serviceAccountId?: string;
  /** Present only in the create/rotate response. */
  secret?: string;
  createdAt?: string;
  lastUsedAt?: string;
}

/** Progress event emitted during upload/download/hashing. */
export interface ProgressEvent {
  phase: "hash" | "upload" | "download";
  /** The relative path of the file being processed. */
  path: string;
  /** Bytes processed so far for this file. */
  loaded: number;
  /** Total bytes for this file, when known. */
  total: number;
}

/** A progress callback. */
export type ProgressCallback = (event: ProgressEvent) => void;
