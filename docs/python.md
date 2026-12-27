# Python SDK (`cav-hub`)

> **Renamed in 0.4.0.** The package was `cavs` (`from cavs import CAVS`) up to 0.3.0. It is now
> `cav-hub`, imported as `cav_hub`; the API is the same. The last `cavs` release only installs
> `cav-hub` and keeps `import cavs` working with a `DeprecationWarning`.

The official Python client for CAVS Hub. This guide follows the standard
17-point structure.

## 1. Requirements

- Python **3.9+**.
- A CAVS Hub endpoint (`https://cavsnode.com` or self-hosted) and a
  access token (`cavs_ci_…` with `repo:write`; see
  [authentication.md](authentication.md)).

## 2. Installation

```bash
pip install cav-hub
```

## 3. Authentication

```bash
export CAVS_TOKEN=cavs_ci_...
export CAVS_API=https://cavsnode.com
```

```python
from cav_hub import CAVS
client = CAVS.from_env()          # or CAVS(token="cavs_ci_...", api="...", org="acme")
```

See [authentication.md](authentication.md) for token kinds and scopes.

## 4. First upload

```python
artifact = client.artifacts.upload(
    path="./model",               # a file or a directory
    project="vision-models",
    name="resnet50",
    kind="model",
    version="1.4.0",
    metadata={"framework": "pytorch", "accuracy": 0.942},
)
print(artifact.reference)         # cavs://acme/vision-models/model/resnet50:1.4.0
print(artifact.deduplication_ratio)
```

## 5. First download

```python
client.artifacts.download(artifact.reference, dest="./restored")
# or by immutable reference / bare oid (with project=)
client.artifacts.download("cavs://acme/vision-models/model/resnet50@sha256:...", dest="./out")
```

Downloads are verified: a file whose `sha256` ≠ its `oid` raises `ChecksumError`
and is never written.

## 6. Versioning

`version` is your logical tag (e.g. `1.4.0`, a git SHA, a date). The immutable
form `…@sha256:<oid>` pins exact bytes — store that in production pipelines.

## 7. Metadata

Pass `metadata=` (any JSON-serialisable dict) and `labels=`. Retrieve with
`client.artifacts.get(id)` and `client.artifacts.versions(id)`.

## 8. Handling secrets

Never hard-code the token. Use `CAVS_TOKEN` from your secret store. The SDK
redacts the token from logs, `repr()` and exceptions.

## 9. CI example (GitHub Actions)

```yaml
- run: pip install cav-hub
- run: |
    python - <<'PY'
    from cav_hub import CAVS
    CAVS.from_env().artifacts.upload(path="./out/model", project="vision-models",
        name="classifier", kind="model", version="${{ github.sha }}")
    PY
  env:
    CAVS_TOKEN: ${{ secrets.CAVS_TOKEN }}
```

(Or use the [GitHub Action](github-action.md).)

## 10. Retries

Requests retry up to 4 times on `429`/`5xx`/network errors with exponential
backoff and jitter, honouring `Retry-After`. Tune with
`CAVS(retry=RetryConfig(max_attempts=6))`.

## 11. Limits

Object size and storage quotas are enforced server-side per plan; exceeding them
raises `QuotaExceededError`. Large uploads stream and resume (re-running an
upload skips objects already stored).

## 12. Common errors

| Exception | Cause |
|---|---|
| `AuthenticationError` | missing/invalid token (401) |
| `AuthorizationError` | token lacks the scope/permission (403) |
| `NotFoundError` | resource doesn't exist (404) |
| `ConflictError` | state conflict (409) |
| `QuotaExceededError` | quota/size exceeded (402/413) |
| `RateLimitError` | throttled (429) — `.retry_after` |
| `ChecksumError` | downloaded bytes didn't match the oid |
| `TemporaryServiceError` | 5xx/network after retries |

All derive from `CAVSError`.

## 13. Compatibility

The SDK targets the `/api/v1` contract and tolerates unknown response fields
(forward-compatible). Semantic-versioned; a `426` reply surfaces a deprecation
notice.

## 14. Uninstall

```bash
pip uninstall cavs
```

## 15. Migration

Coming from ad-hoc `requests` calls or the CLI's HTTP surface: replace them with
`client.artifacts.upload/download`; the wire contract is identical.

## 16. Full example (train → upload → run → lineage)

> The Hub does not serve the runs API yet: until it does, these `runs` calls answer `404`.

```python
from cav_hub import CAVS

client = CAVS.from_env()
run = client.runs.create(project="vision-models", name="train-resnet50",
                         system="local", metadata={"epochs": 50})

art = client.artifacts.upload(path="./model", project="vision-models",
                              name="resnet50", kind="model", version="1.4.0")

client.runs.add_artifacts("vision-models", run.id,
                          [{"reference": art.reference, "role": "output"}])
client.runs.update("vision-models", run.id, status="completed")
```

## 17. Metrics visible in CAVS

Uploads carry telemetry headers (`X-CAVS-Client: python-sdk`), so the Hub
attributes requests, bytes (logical/physical/deduplicated), dedup ratio,
latency, errors and retries to the `python-sdk` integration.
