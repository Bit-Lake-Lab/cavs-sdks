# CAVS canonical API contract (for SDK authors)

This is the **single source of truth** every CAVS SDK and integration in this repo
must implement identically. The Go server (`cavshub`) is the reference
implementation; the Rust CLI (`cavs-hub-cli`) is the reference client. When this
document and the server disagree, the server wins and this document is a bug.

The machine-readable version lives in [`spec/openapi.yaml`](spec/openapi.yaml).
Language-neutral behavioural tests live in [`spec/contract/`](spec/contract/) and
run against every SDK.

---

## 1. Base URL and versioning

- Base URL comes from `CAVS_API` (default `https://cavsnode.com`; dev
  `http://localhost:8080`).
- All control-plane calls are under **`/api/v1`**. Health is `/healthz` (no prefix).
- SDKs follow **Semantic Versioning**. Each SDK sends its version in `User-Agent`
  and `X-CAVS-Integration-Version` (see §7). The server may reply with
  `X-CAVS-Deprecation: <message>` — SDKs surface it as a warning, never an error.

## 2. Authentication

Every authed request carries:

```
Authorization: Bearer <token>
```

Token forms (all opaque to the client; only the prefix is meaningful):

| Prefix | Meaning | Typical use |
|---|---|---|
| `cavs_pat_` | Personal access token (acts as a user: their role ∩ its scopes) | interactive / CLI |
| `cavs_ci_` | CI token (no user: authorized by its scopes alone) | pipelines / CI / SDKs |
| `cavs_repo_` | Repository token (bound to one repository) | a job on a single repository |
| `cavs_sk_` | Service-account key — **planned**: the Hub does not issue these yet | pipelines / CI / SDKs |

Scopes the Hub grants today: `repo:read`, `repo:write`, `repo:admin`, `org:read`, `usage:read`,
`dedup:read`, `dedup:write`, `dedup:admin`. SDKs still recognise `cavs_sk_` so they redact it once
it exists.

Resolution order for the token, in every SDK:
`explicit argument` → `$CAVS_TOKEN` → SDK config file (if the SDK has one).

**Security (mandatory in every SDK):**
- Never print the token in `repr`/`toString`, exceptions, or logs (redact to
  e.g. `cavs_ci_…abcd`).
- Never log full request headers or presigned URLs.
- Validate TLS; honour a custom CA bundle via `CAVS_CA_BUNDLE`.
- Always set connect + read timeouts; cap redirects (≤5).
- Verify content hashes on download; never write a file whose sha256 ≠ oid.
- Guard against path traversal when expanding directories / archive members.
- Clean up temp files on failure; support cancellation.
- Respect `Retry-After`.

## 3. Identifiers

- **oid** = lowercase hex **sha256** of the raw object bytes (64 chars). This is
  the content address used everywhere. SDKs compute it by streaming (never load
  the whole file into memory).
- **project** is an alias of **repository**. The SDK accepts `project=` and maps
  it to a repository within the org.

## 4. Resources & endpoints

`{org}` = organization slug, `{repo}` = repository id. `→ (planned)` marks endpoints
the SDKs implement but the Hub does not serve yet (calls answer `404`); everything else
exists today.

### Identity / discovery
```
GET  /api/v1/users/me
GET  /api/v1/organizations/{org}/repositories
GET  /api/v1/repositories/{repo}/connect
GET  /api/v1/search?q=
GET  /api/v1/organizations/{org}/artifacts?limit=&type=&q=
GET  /api/v1/organizations/{org}/usage
GET  /api/v1/resolve?uri=cavs://…              → (planned)
```

### Artifacts / versions
```
GET  /api/v1/artifacts/{artifact_id}
GET  /api/v1/artifacts/{artifact_id}/versions
```

### Upload session (the data plane — see §5)
```
POST /api/v1/repositories/{repo}/uploads
POST /api/v1/repositories/{repo}/uploads/{session}/objects
POST /api/v1/repositories/{repo}/uploads/{session}/objects/{oid}/complete
POST /api/v1/repositories/{repo}/uploads/{session}/finalize
```

### Download authorization
```
POST /api/v1/repositories/{repo}/downloads/authorize
```

### Snapshots / releases
```
GET  /api/v1/repositories/{repo}/snapshots
POST /api/v1/repositories/{repo}/snapshots
GET  /api/v1/repositories/{repo}/releases
GET  /api/v1/repositories/{repo}/releases/{tag}
```

### Lineage
```
GET   /api/v1/repositories/{repo}/graph
POST  /api/v1/repositories/{repo}/graph/edges
```

### Runs → (planned)
```
POST  /api/v1/repositories/{repo}/runs
GET   /api/v1/repositories/{repo}/runs
GET   /api/v1/repositories/{repo}/runs/{run}
PATCH /api/v1/repositories/{repo}/runs/{run}
POST  /api/v1/repositories/{repo}/runs/{run}/artifacts
```

### Service accounts (org admin) → (planned)
```
GET    /api/v1/organizations/{org}/service-accounts
POST   /api/v1/organizations/{org}/service-accounts
PATCH  /api/v1/organizations/{org}/service-accounts/{id}
DELETE /api/v1/organizations/{org}/service-accounts/{id}
POST   /api/v1/organizations/{org}/service-accounts/{id}/keys        → secret shown once
POST   /api/v1/organizations/{org}/service-accounts/{id}/keys/{key}/rotate
DELETE /api/v1/organizations/{org}/service-accounts/{id}/keys/{key}
```

## 5. Upload / download choreography

Large files are **never** sent through the control plane. They stream directly to
object storage via presigned URLs.

**Upload** (per the doc §11):
1. Compute `{path, oid, size}` for each file (streamed sha256). Fail fast on bad
   paths before opening a session.
2. `POST …/uploads` with `Idempotency-Key` and `{expected_objects: <n>}` →
   `{session_id}`.
3. `POST …/uploads/{session}/objects` with `{objects:[{oid,size}]}` → per oid
   `{oid, upload_url?, exists: bool, error?}`. `exists:true` ⇒ already stored
   (dedup), skip the PUT.
4. For each object needing upload: `PUT <upload_url>` with the raw bytes and
   `Content-Length`. Retriable: rewind and resend on network/5xx.
5. `POST …/uploads/{session}/objects/{oid}/complete` with `{size}`.
6. `POST …/uploads/{session}/finalize` (idempotent) → creates the artifact
   version, bumps repo generation, returns dedup stats:
   `{artifact_id, artifact_reference, version, sha256, logical_bytes,
     physical_bytes, deduplicated_bytes, deduplication_ratio}`.

**Download**:
1. `POST …/downloads/authorize` with `{oids:[…]}` → per oid
   `{oid, download_url?, error?}`.
2. `GET <download_url>` streaming to a **deterministic temp file** while hashing.
3. Verify computed sha256 == oid, else raise `ChecksumError` and delete the temp.
4. Atomically rename temp → destination.

**Resume / multipart (SDK enhancement over the CLI):** re-calling step 3 of the
upload flow reports which oids already `exists`, so an interrupted upload resumes
by skipping stored objects. For a single very large object, SDKs may use HTTP
multipart against the presigned URL when the server advertises it.

## 6. Idempotency

Send `Idempotency-Key: <stable string>` on: create upload session, finalize,
create snapshot, create release, create run, patch run, create lineage edge.
Re-sending the same key returns the same resource without duplication.

## 7. Telemetry headers (every request)

```
User-Agent: cavs-<lang>/<version>
X-CAVS-Client: <python-sdk|javascript-sdk|go-sdk|dotnet-sdk|cli>
X-CAVS-Integration: <cli|python-sdk|javascript-sdk|go-sdk|mlflow|kubeflow|airflow|
                     github-actions|gitlab-ci|unity|unreal|godot|jenkins|generic-http>
X-CAVS-Integration-Version: <version>
X-CAVS-Run-ID: <optional run/correlation id>
```

An SDK defaults `X-CAVS-Integration` to its own client id (e.g. `python-sdk`);
integrations built on top override it (e.g. `mlflow`, `github-actions`).

## 8. Error model

Errors use the envelope:

```json
{ "error": { "code": "quota_exceeded", "message": "human readable" } }
```

Status → typed exception mapping every SDK implements:

| HTTP | Exception (base `CAVSError`) |
|---|---|
| 401 | `AuthenticationError` |
| 403 | `AuthorizationError` |
| 404 | `NotFoundError` |
| 409 | `ConflictError` |
| 413 / 402 (quota) | `QuotaExceededError` |
| 426 | (version unsupported → `CAVSError` w/ deprecation) |
| 429 | `RateLimitError` (respect `Retry-After`) |
| 5xx / network | `TemporaryServiceError` (retried) |
| checksum mismatch (client-side) | `ChecksumError` |
| upload/download transport | `UploadError` / `DownloadError` |

**Retries:** up to 4 attempts on 429 and 5xx and transport errors, with
exponential backoff + jitter, honouring `Retry-After` (capped ~30s).

## 9. `cavs://` URI

```
cavs://{org}/{project}/{kind}/{name}:{version}                logical (mutable)
cavs://{org}/{project}/{kind}/{name}@sha256:{oid}             immutable
```

Example: `cavs://acme-ai/vision-models/model/resnet50:1.4.0`. Production pipelines
store the immutable form. Parser/formatter behaviour is pinned by
[`spec/contract/uri-vectors.json`](spec/contract/uri-vectors.json), shared by the
server and every SDK.
</content>
