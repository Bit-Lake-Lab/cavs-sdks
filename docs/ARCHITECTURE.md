# Architecture

The CAVS SDKs are thin, wire-compatible clients of **one canonical API** — the
same `/api/v1` surface the CLI uses. There is no separate API per tool.

```
Pipeline / engine / CI
        │
        ▼
SDK (cavs / @bitlakelab/cavs-hub / GitHub Action) ── implements ──▶ CONTRACT.md
        │
        ▼
CAVS Hub  /api/v1   (Go control plane; Rust CLI is the reference client)
        ├── Authorization (service accounts, scopes)
        ├── Upload sessions + deduplication
        ├── Presigned object storage (the data plane)
        ├── Artifacts, versions, snapshots, releases
        ├── Runs & lineage
        └── Usage / telemetry
```

## Content addressing

Every object's identity is the lowercase hex **sha256 of its bytes** — the
`oid`. The SDK computes it by streaming (never loading a whole file into memory).
Because objects are content-addressed, an object the Hub already stores is
skipped on upload — that's deduplication, and it's what makes re-uploads cheap.

## The data plane is separate from the control plane

Large files never pass through the API server. Instead:

1. The SDK computes `{path, oid, size}` for each file.
2. It opens an **upload session** and asks the API to **authorize** the objects.
3. The API returns a **presigned URL** per object that still needs uploading
   (objects that already `exist` are skipped).
4. The SDK **streams** bytes straight to object storage via those URLs.
5. It **completes** each object and **finalizes** the session, which creates the
   artifact version and returns dedup stats.

Downloads mirror this: authorize → stream from a presigned URL → verify
`sha256 == oid` → atomic rename.

See [`../CONTRACT.md`](../CONTRACT.md) §5 for the exact choreography.

## One contract, many clients

`CONTRACT.md` is the single source of truth. The Go server is the reference
implementation; the Rust CLI is the reference client; each SDK implements the
same endpoints, the same `Bearer cavs_…` auth, the same error model and the same
`cavs://` URI scheme. Shared vectors in [`../spec/contract/`](../spec/contract/)
(`uri-vectors.json`, `hash-vectors.json`) are consumed by the server and every
SDK so the `oid` and `cavs://` parsing can never drift.

## `cavs://` references

```
cavs://{org}/{project}/{kind}/{name}:{version}          logical (mutable)
cavs://{org}/{project}/{kind}/{name}@sha256:{oid}        immutable
```

Production pipelines store the immutable form. `project` is an alias for a
repository.
