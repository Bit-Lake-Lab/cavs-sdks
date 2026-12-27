# CAVS — Upload Artifact (GitHub Action)

Upload a file or directory to **CAVS Hub** as a
versioned, deduplicated, content-addressed artifact — straight from a workflow.
Built on [`@bitlakelab/cav-hub`](../../typescript).

**You need** a CAVS Hub account, a CI token (`cavs_ci_…`) with `repo:write` stored as a
repository or organization secret, and the `project` (repository) already created on the Hub:
a `repo:write` token cannot create repositories.

## Usage

```yaml
- name: Upload model to CAVS
  uses: Bit-Lake-Lab/cavs-sdks/integrations/github-action@v0.4.0
  id: cavs
  with:
    path: ./output/model
    project: vision-models
    name: classifier
    kind: model
    version: ${{ github.sha }}
  env:
    CAVS_TOKEN: ${{ secrets.CAVS_TOKEN }}   # a cavs_ci_… token with repo:write
    # CAVS_API: https://cavsnode.com        # optional; or use the `api` input

- name: Show dedup savings
  run: |
    echo "reference: ${{ steps.cavs.outputs.artifact-reference }}"
    echo "saved:     ${{ steps.cavs.outputs.deduplicated-bytes }} bytes"
    echo "ratio:     ${{ steps.cavs.outputs.deduplication-ratio }}"
```

## Inputs

| Input | Required | Description |
|---|---|---|
| `path` | yes | File or directory to upload. |
| `project` | yes | Project (repository slug or id) to upload into. |
| `name` | yes | Artifact name. |
| `kind` | yes | Artifact kind (`model`, `dataset`, `app-build`, `game-build`, …). |
| `version` | yes | Version tag. |
| `org` | no | Organization slug (defaults to the token's org). |
| `api` | no | Hub API base URL (defaults to `$CAVS_API` or the public Hub). |

The token is read from the **`CAVS_TOKEN`** environment variable — never pass it as
an input (inputs can leak into logs). It is never printed by the action or the SDK.

## Outputs

| Output | Description |
|---|---|
| `artifact-id` | Id of the created artifact. |
| `artifact-reference` | Canonical `cavs://` reference. |
| `version` | The created version. |
| `sha256` | Artifact sha256 (root oid). |
| `logical-bytes` | Total logical bytes. |
| `physical-bytes` | Physical bytes stored after dedup. |
| `deduplicated-bytes` | Bytes saved by deduplication. |
| `deduplication-ratio` | `deduplicated / logical` (0–1). |

The action sends `X-CAVS-Integration: github-actions` and the workflow run id as
`X-CAVS-Run-ID`, so uploads are attributed to CI in the Hub's metrics.

> **OIDC (roadmap):** a future release will exchange a GitHub OIDC token for a
> short-lived CAVS credential, removing the need for a long-lived `CAVS_TOKEN`
> secret. See [`../../docs/ROADMAP.md`](../../docs/ROADMAP.md).

## Development

```bash
npm ci
npm run lint && npm run typecheck && npm test   # vitest
npm run build                                    # tsup → dist/index.js (bundled, committed)
```

`dist/index.js` is a bundled, committed artifact so the action runs without an
install step. Rebuild and commit it whenever `src/` changes.

## License

Apache 2.0 — see [`../../LICENSE`](../../LICENSE).
