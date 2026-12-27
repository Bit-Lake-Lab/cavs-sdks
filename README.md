<div align="center">

# CAVS SDKs

**Official client SDKs and integrations for **CAVS Hub** — the deduplicating artifact store for AI, CI/CD and build pipelines.**

[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
[![Python](https://img.shields.io/badge/python-3.9%2B-blue.svg)](python/)
[![TypeScript](https://img.shields.io/badge/typescript-Node%2018%2B-blue.svg)](typescript/)

</div>

CAVS Hub stores large artifacts once and delivers only the bytes a client is
missing — content-addressed, deduplicated, versioned and traceable. These SDKs let
your pipelines talk to the **same canonical API** the CLI uses, so a Python
training job, a GitHub Actions release, and (soon) an MLflow run all share one
API, one permission model, one data plane and one set of metrics.

Built on the open-source [CAVS](https://bitlakelab.com/cavs) core
([source](https://github.com/Bit-Lake-Lab/cavs)).

**You need** an account on a CAVS Hub (the hosted service or your own deployment) and an
access token; see [Authentication](#authentication).

> One API. Many ecosystems. See [`CONTRACT.md`](CONTRACT.md) for the exact wire
> contract every SDK implements, and the [architecture doc](docs/ARCHITECTURE.md)
> for how it fits together.

## What's here

| Package | Language | Status | Path |
|---|---|---|---|
| `cav-hub` | Python 3.9+ | 🟢 in this repo | [`python/`](python/) |
| `@bitlakelab/cav-hub` | TypeScript / Node 18+ | 🟢 in this repo | [`typescript/`](typescript/) |
| `@bitlakelab/cav-dedup` | TypeScript / Node 18+ | 🟢 in this repo | [`dedup/sdk/`](dedup/sdk/) |
| `cavs upload-artifact` | GitHub Action | 🟢 in this repo | [`integrations/github-action/`](integrations/github-action/) |
| `cavs` (PyPI) | Python | ⚠️ deprecated, installs `cav-hub` | [`python-compat/`](python-compat/) |
| MLflow, Kubeflow Pipelines and Airflow integrations; Go and .NET SDKs; Unity/Unreal | — | 🗺️ [roadmap](docs/ROADMAP.md) | — |

## Quick start

### Python

```bash
pip install cav-hub
```

```python
from cav_hub import CAVS

client = CAVS.from_env()          # reads CAVS_TOKEN + CAVS_API

artifact = client.artifacts.upload(
    path="./model",
    project="vision-models",
    name="resnet50",
    kind="model",
    version="1.4.0",
    metadata={"framework": "pytorch", "accuracy": 0.942},
)
print(artifact.reference)          # cavs://acme-ai/vision-models/model/resnet50:1.4.0

client.artifacts.download(artifact.reference, dest="./restored")
```

### TypeScript

```bash
npm install @bitlakelab/cav-hub
```

```ts
import { CAVS } from "@bitlakelab/cav-hub";

const client = CAVS.fromEnv();

const artifact = await client.artifacts.upload({
  path: "./model",
  project: "vision-models",
  name: "resnet50",
  kind: "model",
  version: "1.4.0",
});
console.log(artifact.reference);
```

### GitHub Action

```yaml
- name: Upload model to CAVS
  uses: Bit-Lake-Lab/cavs-sdks/integrations/github-action@v0.4.0
  with:
    path: ./output/model
    project: vision-models
    name: classifier
    kind: model
    version: ${{ github.sha }}
  env:
    CAVS_TOKEN: ${{ secrets.CAVS_TOKEN }}
```

## Authentication

Create an access token in the CAVS dashboard (**Organization settings → Tokens**). For CI and
scripts use a CI token (`cavs_ci_…`) with the `repo:write` scope (`repo:read` is enough to
download); a personal token (`cavs_pat_…`) acts as you.

```bash
export CAVS_TOKEN=cavs_ci_...
export CAVS_API=https://cavsnode.com        # or your self-hosted Hub
```

Never commit tokens. SDKs redact them from logs and errors. See
[`CONTRACT.md`](CONTRACT.md) §2 for the full security contract.

## Documentation

- [`docs/`](docs/) — per-SDK and per-integration guides (install → first upload →
  first download → metadata → CI example → errors → migration).
- [`CONTRACT.md`](CONTRACT.md) — the canonical API contract.
- [Landing site](https://bit-lake-lab.github.io/cavs-sdks/) — overview and integration walkthroughs.

## Development & testing

This is a monorepo; each SDK is independent but shares the contract in
[`CONTRACT.md`](CONTRACT.md) and the language-neutral cases in
[`spec/contract/`](spec/contract/). Every SDK ships with unit tests (mock HTTP)
and must stay at **≥90% line coverage**; the cross-SDK **contract runner** in
[`testing/`](testing/) replays the same behavioural suite against a local Hub.

See [`CONTRIBUTING.md`](CONTRIBUTING.md) for setup and the per-SDK commands.

## License

Apache 2.0 — see [`LICENSE`](LICENSE) and [`NOTICE`](NOTICE).
