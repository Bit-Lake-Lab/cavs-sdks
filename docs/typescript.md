# TypeScript SDK (`@bitlakelab/cav-hub`)

The official TypeScript/JavaScript client for CAVS Hub. This guide follows the
standard 17-point structure.

## 1. Requirements

- Node **18+** (global `fetch`, Web Streams, `node:crypto`).
- A CAVS Hub endpoint and an access token (`cavs_ci_…` with `repo:write`; see
  [authentication.md](authentication.md)).

## 2. Installation

```bash
npm install @bitlakelab/cav-hub
```

Ships ESM + CJS with type declarations.

## 3. Authentication

```bash
export CAVS_TOKEN=cavs_ci_...
export CAVS_API=https://cavsnode.com
```

```ts
import { CAVS } from "@bitlakelab/cav-hub";
const client = CAVS.fromEnv();     // or new CAVS({ token: "cavs_ci_...", api, org })
```

## 4. First upload

```ts
const artifact = await client.artifacts.upload({
  path: "./model",
  project: "vision-models",
  name: "resnet50",
  kind: "model",
  version: "1.4.0",
  metadata: { framework: "pytorch" },
  onProgress: (e) => console.log(e.phase, e.path, e.loaded, "/", e.total),
});
console.log(artifact.reference, artifact.deduplicationRatio);
```

## 5. First download

```ts
await client.artifacts.download(artifact.reference, { dest: "./restored" });
```

Every object is verified (`sha256 === oid`) before it is written; a mismatch
throws `ChecksumError`.

## 6. Versioning

Use a logical `version` tag; pin to the immutable `…@sha256:<oid>` form for
production. `uri.parse` / `uri.format` handle `cavs://` references.

## 7. Metadata

Pass `metadata` on upload; read back with `client.artifacts.get(id)` and
`client.artifacts.versions(id)`.

## 8. Handling secrets

Read `CAVS_TOKEN` from your secret store. The SDK redacts tokens from errors and
never logs presigned URLs.

## 9. CI example (GitHub Actions)

Prefer the [GitHub Action](github-action.md). To script it directly:

```yaml
- run: npm i -g @bitlakelab/cav-hub tsx
- run: |
    tsx -e 'import {CAVS} from "@bitlakelab/cav-hub"; await CAVS.fromEnv().artifacts.upload({
      path:"./out", project:"vision-models", name:"classifier", kind:"model",
      version: process.env.GITHUB_SHA })'
  env:
    CAVS_TOKEN: ${{ secrets.CAVS_TOKEN }}
```

## 10. Retries

Up to 4 retries on `429`/`5xx`/network with backoff + jitter, honouring
`Retry-After`. Configure via `new CAVS({ maxRetries, timeoutMs })`.

## 11. Limits

Server-enforced object size/quota → `QuotaExceededError`. Uploads stream and
resume; nothing is buffered whole in memory.

## 12. Common errors

`CAVSError` and subclasses: `AuthenticationError`, `AuthorizationError`,
`NotFoundError`, `ConflictError`, `QuotaExceededError`, `RateLimitError`
(`.retryAfterMs`), `ChecksumError`, `UploadError`, `DownloadError`,
`TemporaryServiceError`.

## 13. Compatibility

Targets `/api/v1`; unknown response fields are ignored. Semver; a `426` reply
triggers the `onDeprecation` callback.

## 14. Uninstall

```bash
npm remove @bitlakelab/cav-hub
```

## 15. Migration

From hand-rolled `fetch` calls: swap them for `client.artifacts.*`. An injectable
`fetch` option makes the client easy to mock in your own tests.

## 16. Full example

> The Hub does not serve the runs API yet: until it does, these `runs` calls answer `404`.

```ts
import { CAVS } from "@bitlakelab/cav-hub";

const client = CAVS.fromEnv();
const run = await client.runs.create("vision-models", { name: "train", system: "node" });
const art = await client.artifacts.upload({
  path: "./model", project: "vision-models", name: "resnet50", kind: "model", version: "1.4.0",
});
await client.runs.addArtifacts("vision-models", run.id, [{ reference: art.reference, role: "output" }]);
await client.runs.update("vision-models", run.id, { status: "completed" });
```

## 17. Metrics visible in CAVS

Requests carry `X-CAVS-Client: javascript-sdk`, so the Hub attributes usage,
bytes, dedup ratio, latency, errors and retries to the `javascript-sdk`
integration.
