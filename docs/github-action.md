# GitHub Action (`upload-artifact`)

Upload an artifact to CAVS Hub from a GitHub Actions workflow. Built on
[`@bitlakelab/cav-hub`](typescript.md). Follows the standard 17-point structure.

## 1. Requirements

- A GitHub repository with Actions enabled.
- A CAVS CI token (`cavs_ci_…`) with `repo:write`, stored as a repo/org secret (`CAVS_TOKEN`).
- The `project` (repository) already created on the Hub.

## 2. Installation

No install step — reference the action:

```yaml
uses: Bit-Lake-Lab/cavs-sdks/integrations/github-action@v0.4.0
```

## 3. Authentication

Provide the token via the **`CAVS_TOKEN`** environment variable (never as an
input — inputs can leak into logs):

```yaml
env:
  CAVS_TOKEN: ${{ secrets.CAVS_TOKEN }}
```

## 4. First upload

```yaml
- uses: Bit-Lake-Lab/cavs-sdks/integrations/github-action@v0.4.0
  id: cavs
  with:
    path: ./output/model
    project: vision-models
    name: classifier
    kind: model
    version: ${{ github.sha }}
  env:
    CAVS_TOKEN: ${{ secrets.CAVS_TOKEN }}
```

## 5. First download

The action uploads; download with the [Python](python.md)/[TypeScript](typescript.md)
SDK or the CLI in a later step, using the emitted `artifact-reference`.

## 6. Versioning

Use `${{ github.sha }}` for immutable-per-commit versions, or a release tag.

## 7. Metadata

Metadata beyond name/kind/version isn't exposed as inputs yet; use an SDK step if
you need rich metadata. The Hub records the git ref via telemetry.

## 8. Handling secrets

`CAVS_TOKEN` must be a GitHub secret. The action and SDK redact it from logs.

## 9. CI example with outputs

```yaml
- uses: Bit-Lake-Lab/cavs-sdks/integrations/github-action@v0.4.0
  id: cavs
  with: { path: ./out, project: vision-models, name: classifier, kind: model, version: ${{ github.sha }} }
  env: { CAVS_TOKEN: ${{ secrets.CAVS_TOKEN }} }
- run: |
    echo "ref:   ${{ steps.cavs.outputs.artifact-reference }}"
    echo "saved: ${{ steps.cavs.outputs.deduplicated-bytes }} bytes"
    echo "ratio: ${{ steps.cavs.outputs.deduplication-ratio }}"
```

## 10. Retries

Inherited from the SDK: 4 retries on `429`/`5xx`/network with backoff, honouring
`Retry-After`.

## 11. Limits

Server-enforced quotas surface as a failed step with the error message.

## 12. Common errors

A missing `CAVS_TOKEN`, an invalid token, or a quota breach fail the step with a
clear `::error::` message (no token is printed).

## 13. Compatibility

Runs on the `node20` action runtime. Pin to a release tag (`@v0.4.0`).

## 14. Uninstall

Remove the `uses:` step.

## 15. Migration

Replacing `actions/upload-artifact` (which stores build artifacts on GitHub) with
CAVS gives you content-addressed dedup, versioning and a permanent, cross-workflow
store addressable by `cavs://`.

## 16. Full example

```yaml
name: release
on: { push: { tags: ["v*"] } }
jobs:
  publish:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: ./build.sh
      - uses: Bit-Lake-Lab/cavs-sdks/integrations/github-action@v0.4.0
        id: cavs
        with:
          path: ./dist
          project: my-app
          name: win64-shipping
          kind: app-build
          version: ${{ github.ref_name }}
        env:
          CAVS_TOKEN: ${{ secrets.CAVS_TOKEN }}
      - run: echo "Published ${{ steps.cavs.outputs.artifact-reference }}"
```

## 17. Metrics visible in CAVS

The action sends `X-CAVS-Integration: github-actions` and the workflow run id as
`X-CAVS-Run-ID`, so uploads are attributed to `github-actions` in the Hub's
metrics, with dedup savings visible per run.

## Inputs & outputs

See the [action README](../integrations/github-action/README.md) for the full
input/output tables.
