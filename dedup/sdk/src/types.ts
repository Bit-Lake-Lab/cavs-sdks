/**
 * Wire types for the CAVS Dedup API.
 *
 * Field names are the server's, in snake_case, deliberately: a type that renamed
 * them would be a second contract to keep in sync with the first. What the handlers
 * return is what you get.
 */

// --- catalogue -------------------------------------------------------------

export interface Service {
  id: string;
  name: string;
  tagline: string;
  description: string;
  plan_prefix: string;
  free_plan_id: string;
  dashboard_path: string;
  docs_path: string;
  available: boolean;
  order: number;
}

export interface Plan {
  id: string;
  name: string;
  description: string;
  price_cents_monthly: number;
  currency: string;
  is_custom: boolean;
  max_object_size_bytes: number;
  max_physical_storage_bytes: number;
  max_download_bytes_monthly: number;
  byos_included: boolean;
  features: Record<string, unknown>;
  service_id?: string;
  /** What a customer pays to PROCESS: logical volume pushed through per month. */
  max_logical_bytes_monthly?: number;
  /** What a customer pays to KEEP: their tenant-unique footprint. */
  max_unique_bytes?: number;
  [key: string]: unknown;
}

/**
 * A chunker profile. Immutable for a domain's lifetime — changing it would silently
 * stop new content deduplicating against everything already stored.
 */
export interface ChunkerProfile {
  id: string;
  full_id: string;
  minimum: number;
  average: number;
  maximum: number;
  normalization: number;
  implementation_version: number;
  workload: string;
}

export interface ProfilesResponse {
  algorithm: string;
  hash: string;
  profiles: ChunkerProfile[];
}

export interface Subscription {
  [key: string]: unknown;
}

export interface Entitlement {
  service: Service;
  plan: Plan | null;
  subscription: Subscription | null;
  active: boolean;
}

// --- domains and namespaces ------------------------------------------------

export type StorageMode = "managed" | "byos";

export interface Domain {
  id: string;
  organization_id: string;
  name: string;
  slug: string;
  status: string;
  chunker_profile: string;
  codec: string;
  encryption_mode: string;
  key_generation: number;
  storage_mode: StorageMode;
  storage_connection_id: string | null;
  key_prefix: string;
  pack_target_bytes: number;
  pack_max_bytes: number;
  index_generation: number;
  logical_bytes: number;
  unique_bytes: number;
  stored_bytes: number;
  dead_bytes: number;
  chunk_count: number;
  pack_count: number;
  object_count: number;
  manifest_count: number;
  last_ingest_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreateDomainInput {
  name: string;
  slug: string;
  /** Fixed for the domain's lifetime — chosen once, at creation. */
  chunker_profile?: string;
  codec?: string;
  encryption_mode?: string;
  storage_mode?: StorageMode;
  /** Binds a bring-your-own-storage bucket. */
  storage_connection_id?: string | null;
  key_prefix?: string;
  pack_target_bytes?: number;
  pack_max_bytes?: number;
}

/**
 * What is safe to change on a live domain.
 *
 * The chunker profile, the encryption mode and the storage binding are absent by
 * design: each, changed in place, would break the relationship between stored
 * content and the metadata describing it. Moving a domain is a migration, not a PATCH.
 */
export interface UpdateDomainInput {
  name?: string;
  pack_target_bytes?: number;
  pack_max_bytes?: number;
  status?: string;
}

export interface Namespace {
  id: string;
  domain_id: string;
  organization_id: string;
  kind: string;
  name: string;
  versioning: boolean;
  retain_versions: number;
  object_count: number;
  logical_bytes: number;
  created_at: string;
}

export interface CreateNamespaceInput {
  name: string;
  kind?: string;
  versioning?: boolean;
  retain_versions?: number;
}

export interface UpdateNamespaceInput {
  versioning?: boolean;
  retain_versions?: number;
}

export interface NamespaceDetail {
  namespace: Namespace;
  object_count: number;
}

// --- objects (the data plane) ----------------------------------------------

/** One logical reference: a key at a version. */
export interface ObjectRef {
  id: string;
  key: string;
  version_id: string;
  is_current: boolean;
  manifest_id: string;
  logical_size: number;
  content_blake3: string;
  content_sha256?: string;
  etag: string;
  content_type?: string;
  delete_marker: boolean;
  legal_hold: boolean;
  retain_until?: string | null;
  created_at: string;
}

export interface ListObjectsResult {
  objects: ObjectRef[];
  /** Set when a `delimiter` was given — the "folders" under the prefix. */
  common_prefixes: string[];
  truncated: boolean;
  next_start_after: string;
}

export interface ListVersionsResult {
  key: string;
  versions: ObjectRef[];
}

/**
 * What one ingest actually did.
 *
 * The four byte counts are the whole point of the service and are deliberately kept
 * apart: `logical` is what you sent, `unique` is what the tenant did not already
 * have, `stored` is what landed in the bucket after compression, and `deduped` is
 * the difference deduplication made. One collapsed "savings" number would hide
 * whether the data shrank because it repeats or because it compresses.
 */
export interface PutObjectResult {
  key: string;
  version_id: string;
  manifest_id: string;
  etag: string;
  logical_bytes: number;
  unique_bytes: number;
  stored_bytes: number;
  deduped_bytes: number;
  chunks: number;
  unique_chunks: number;
  packs_sealed: number;
  duration_ms: number;
}

/** Metadata answered from the control plane alone — no pack is touched. */
export interface HeadObjectResult {
  key: string;
  size: number;
  etag: string;
  contentType?: string;
  lastModified?: string;
  versionId?: string;
  manifestId?: string;
}

/** A restore in progress: headers resolved, body still streaming. */
export interface GetObjectResult {
  key: string;
  /** Bytes this response carries — the range's length for a partial read. */
  size: number;
  /** The object's full size, from `Content-Range` when the read was partial. */
  totalSize: number;
  etag: string;
  contentType?: string;
  versionId?: string;
  manifestId?: string;
  /** True when a `Range` was served (HTTP 206). */
  partial: boolean;
  /** Distinct packs this read had to touch. */
  packsTouched?: number;
  /**
   * Backend bytes fetched per byte served. Above ~2 the profile is fetching much
   * more than it delivers, and the domain's chunker advice will say so.
   */
  readAmplification?: number;
  /** The bytes. Consume exactly once. */
  body: ReadableStream<Uint8Array>;
  /** Buffer the whole body. Only sensible for objects you know are small. */
  arrayBuffer(): Promise<ArrayBuffer>;
  /** Buffer the whole body and decode it as UTF-8 text. */
  text(): Promise<string>;
}

export interface DeleteObjectResult {
  key: string;
  deleted?: boolean;
  version_id?: string;
  /** True when versioning turned the delete into a marker and kept the history. */
  delete_marker?: boolean;
  versions_deleted?: number;
}

// --- chunk existence -------------------------------------------------------

export interface BatchCheckChunk {
  /** A BLAKE3-256 digest, hex-encoded. */
  hash: string;
  length?: number;
}

export interface BatchCheckEntry {
  ordinal: number;
  state: "present" | "upload-required";
}

/**
 * The answer is scoped to the caller's own domain and its shape is constant — one
 * entry per chunk asked about, in order. A response whose size varied with the number
 * of hits would leak that count, which is why it does not.
 */
export interface BatchCheckResult {
  generation: number;
  results: BatchCheckEntry[];
  proof_required: boolean;
}

export interface ProofChallenge {
  id: string;
  chunk_hash: string;
  ranges?: Array<{ offset: number; length: number }>;
  expires_at?: string;
  [key: string]: unknown;
}

// --- usage and advice ------------------------------------------------------

export interface Usage {
  period: string;
  logical_bytes: number;
  unique_bytes: number;
  stored_bytes: number;
  deduped_bytes: number;
  uploaded_bytes: number;
  restored_bytes: number;
  backend_bytes: number;
  requests: number;
  hashes_checked: number;
  objects: number;
  dedup_ratio: number;
  dedup_reduction_percent: number;
  compression_ratio: number;
  total_reduction_percent: number;
  restore_read_amplification: number;
}

export interface OrgUsage {
  period_usage: Usage;
  plan: Plan | null;
  /** Current footprint — what is billed to KEEP, as opposed to what moved. */
  current: {
    unique_bytes: number;
    stored_bytes: number;
    logical_bytes: number;
    domains: number;
  };
}

/** What a restore costs in backend bytes, with its inputs so the ratio can be checked. */
export interface ReadAmplification {
  ratio: number;
  restored_bytes: number;
  backend_bytes: number;
  requests: number;
  measured: boolean;
  assessment: string;
}

/**
 * Guidance about the domain's chunker profile. `confident: false` means there is not
 * enough measured data to justify a change — labelled rather than hidden, because
 * advice drawn from no data still gets acted on.
 */
export interface ChunkerAdvice {
  current_profile: string;
  recommended_profile: string;
  reason: string;
  confident: boolean;
  actionable: boolean;
  caveat?: string;
}

export interface DomainUsage {
  domain: Domain;
  period_usage: Usage;
  catalog: {
    live_chunks: number;
    live_stored_bytes: number;
    live_logical_bytes: number;
    /** Deleted but not yet collected — distinct from "dedup is not working". */
    dead_chunks: number;
    dead_stored_bytes: number;
  };
  read_amplification: ReadAmplification;
  chunker_advice: ChunkerAdvice;
}

export interface UsageSeriesPoint {
  day: string;
  logical_bytes: number;
  unique_bytes: number;
  stored_bytes: number;
  deduped_bytes: number;
  restored_bytes: number;
}

// --- packs, indexes, GC ----------------------------------------------------

export interface Pack {
  id: string;
  object_key: string;
  bucket: string;
  total_bytes: number;
  stored_bytes: number;
  logical_bytes: number;
  live_bytes: number;
  chunk_count: number;
  live_chunks: number;
  codec: string;
  key_generation: number;
  pack_hash: string;
  state: string;
  verified_at: string | null;
  created_at: string;
}

export interface IndexGeneration {
  id: string;
  generation: number;
  prefix: string;
  segment_count: number;
  chunk_count: number;
  total_bytes: number;
  bloom_bits: number;
  bloom_hashes: number;
  status: string;
  published_at: string | null;
  created_at: string;
}

export interface GCRun {
  id: string;
  generation: number;
  status: string;
  dry_run: boolean;
  root_barrier: string;
  grace_until: string;
  manifests_scanned: number;
  chunks_marked: number;
  chunks_tombstoned: number;
  packs_swept: number;
  packs_compacted: number;
  dead_bytes_found: number;
  bytes_reclaimed: number;
  bytes_rewritten: number;
  safety_violations: number;
  error?: string;
  started_at: string;
  finished_at: string | null;
}

export interface KeyGeneration {
  id: string;
  generation: number;
  suite: string;
  status: string;
  created_at: string;
  retired_at: string | null;
}

// --- exports ---------------------------------------------------------------

export interface ExportEstimate {
  objects: number;
  logical_bytes: number;
  backend_bytes: number;
  write_requests: number;
  read_requests: number;
  fetch_ratio: number;
}

/** What an export costs on one provider. */
export interface ExportCost {
  provider: string;
  prices_as_of: string;
  read_usd: number;
  egress_usd: number;
  read_request_usd: number;
  write_usd: number;
  total_usd: number;
  /** Keeping the copy is a subscription, not part of the one-off. */
  destination_storage_monthly_usd: number;
  dominant: string;
  note?: string;
}

export interface TenantExport {
  id: string;
  domain_id: string;
  namespace_id?: string;
  status: string;
  dry_run: boolean;
  destination: string;
  include_versions: boolean;
  cursor: string;
  objects_total: number;
  objects_done: number;
  objects_failed: number;
  verified: number;
  logical_bytes: number;
  backend_bytes: number;
  failures?: string[];
  estimate?: ExportEstimate;
  created_at: string;
  started_at?: string;
  finished_at?: string;
  error?: string;
}

/** An export with the two derived answers: is it a usable copy, and what did it cost. */
export interface ExportRow {
  export: TenantExport;
  complete: boolean;
  cost: Record<string, ExportCost> | null;
}

export interface CreateExportInput {
  destination: string;
  dry_run?: boolean;
  include_versions?: boolean;
  namespace_id?: string;
}

// --- S3 gateway credentials ------------------------------------------------

/** The secret is not part of this type: it is returned once, by create, and never again. */
export interface Credential {
  id: string;
  name: string;
  access_key_id: string;
  namespace_id?: string;
  read_only: boolean;
  status: string;
  last_used_at: string | null;
  expires_at?: string;
  created_at: string;
}

export interface CredentialCreated {
  credential: Credential;
  secret_access_key: string;
  endpoint: string;
  api_endpoint: string;
  warning: string;
}

export interface CredentialList {
  credentials: Credential[];
  /** Comes from the server, never a constant here — it is the host this deployment answers on. */
  endpoint: string;
  api_endpoint: string;
}

export interface CreateCredentialInput {
  name: string;
  /** Restrict to one namespace. Recommended: a credential for one app should not read every bucket. */
  namespace_id?: string;
  read_only?: boolean;
  /** Zero means no expiry. */
  expires_in_days?: number;
}
