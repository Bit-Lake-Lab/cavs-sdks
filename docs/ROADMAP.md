# Roadmap

Shipping today: the **Python SDK**, the **TypeScript SDK**, and the **GitHub
Action**. Everything below builds on the same canonical contract
([`../CONTRACT.md`](../CONTRACT.md)) — one API, one permission model, one data
plane, one set of metrics.

## Next — AI ecosystem

- **MLflow plugin** (`mlflow-cavs`) — a custom MLflow artifact repository for the
  `cavs://` scheme so `mlflow.log_artifact` / `log_artifacts` write to CAVS, with
  the MLflow run mapped to a CAVS run and its metadata (run id, experiment, git
  commit, framework, tags).
- **Hugging Face import/export** — `cav import huggingface …` / `cav export …`.
- **safetensors / shards helpers** — treat a model as a set (shards, tokenizer,
  LoRA adapters, config, weight index), not a single file.

## Then — orchestrators

- **Kubeflow components** (`cavs-kfp`) — `cavs-upload-artifact`,
  `cavs-download-artifact`, `cavs-create-snapshot`, `cavs-promote-release`.
- **Airflow provider** (`apache-airflow-providers-cavs`) — `CAVSHook`,
  `CAVSUploadOperator`, `CAVSDownloadOperator`, `CAVSArtifactSensor`.
- **GitLab CI template**, and **OIDC** for GitHub/GitLab plus cloud Workload
  Identity to remove long-lived secrets.

## Additional SDKs

- **Go** (`github.com/cavs-hub/cavs-go`) — operators, controllers, CI tooling.
- **.NET** (`CAVS.SDK`) — the base for the Unity and studio integrations.

## Game engines

- **Unity** (`com.cavs.hub`) — post-build upload, config window, progress/cancel.
- **Unreal** — a RunUAT step after `BuildCookRun`; later an Editor plugin.
- **Godot** — editor plugin / GDScript, subject to demand.

## Testing infrastructure

- A **cross-SDK contract runner** (`testing/`) that replays one language-neutral
  behavioural suite (`spec/contract/`) against every SDK using a local Hub stack,
  so all SDKs are proven to implement the contract identically.

Priorities may shift with demand. See the build order in the source planning doc.
