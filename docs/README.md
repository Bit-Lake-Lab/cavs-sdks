# CAVS SDKs — documentation

Official client SDKs and integrations for [CAVS Hub](https://github.com/Bit-Lake-Lab/cavs-hub).

## Start here

- [Architecture](ARCHITECTURE.md) — how the SDKs relate to the Hub and the CLI.
- [Authentication](authentication.md) — service accounts, `cavs_sk_` keys, scopes, security.
- [`../CONTRACT.md`](../CONTRACT.md) — the canonical API every SDK implements.

## Per-SDK guides

Each follows the same 17-point structure (requirements → install → auth → first
upload → first download → versioning → metadata → secrets → CI example → retries
→ limits → common errors → compatibility → uninstall → migration → full example →
metrics).

- [Python SDK (`cav-hub`)](python.md)
- [TypeScript SDK (`@bitlakelab/cav-hub`)](typescript.md)
- [GitHub Action (`upload-artifact`)](github-action.md)

## What's next

- [Roadmap](ROADMAP.md) — MLflow, Kubeflow, Airflow, Go, .NET, Unity, Unreal.
