# Authentication

CAVS SDKs authenticate with a bearer token:

```
Authorization: Bearer <token>
```

## Token types

| Prefix | Meaning | Use |
|---|---|---|
| `cavs_sk_` | **Service-account key** (no user) | pipelines, CI, SDKs — **recommended** |
| `cavs_pat_` | Personal access token (acts as a user) | interactive / local |
| `cavs_ci_`, `cavs_repo_` | legacy machine tokens | still accepted |

Create a **service account** in the CAVS dashboard, give it the least scopes it
needs, then create a key. The secret is shown **once** — store it as a CI secret.

## Providing the token

Resolution order in every SDK: **explicit argument → `$CAVS_TOKEN`**.

```bash
export CAVS_TOKEN=cavs_sk_...
export CAVS_API=https://cavsnode.com     # or your self-hosted Hub
```

```python
from cav_hub import CAVS
client = CAVS.from_env()                  # or CAVS(token="cavs_sk_...")
```

```ts
import { CAVS } from "@bitlakelab/cav-hub";
const client = CAVS.fromEnv();            // or new CAVS({ token: "cavs_sk_..." })
```

## Scopes

Grant the minimum required:

```
artifacts:read   artifacts:write   artifacts:delete
snapshots:read   snapshots:write
releases:read    releases:write
runs:read        runs:write
lineage:read     lineage:write
usage:read       admin:service-accounts
```

Typical roles:

- **Training pipeline** — `artifacts:read`, `artifacts:write`, `runs:write`, `lineage:write`.
- **Deploy pipeline** — `artifacts:read`, `releases:read`.

`artifacts:delete` is never granted by default. A service account can also be
restricted to specific projects (repositories).

## Managing service accounts from an SDK

```python
sa = client.service_accounts.create("prod-training", scopes=["artifacts:write", "runs:write"])
key = client.service_accounts.create_key(sa.id)   # key.key shown once
```

```ts
const sa = await client.serviceAccounts.create({ name: "prod-training", scopes: ["artifacts:write"] });
const key = await client.serviceAccounts.createKey(sa.id);  // key.secret shown once
```

## Security do's & don'ts

The SDKs enforce these (see [`../CONTRACT.md`](../CONTRACT.md) §2):

- Tokens are **redacted** from `repr`/`toString`, logs and exceptions (e.g. `cavs_sk_…abcd`).
- Presigned URLs and full request headers are **never** logged.
- TLS is validated; a custom CA is honoured via `CAVS_CA_BUNDLE`.
- Every downloaded object is verified (`sha256 == oid`) before it is written.
- Directory expansion guards against path traversal; temp files are cleaned up on failure.
- `Retry-After` is respected.

**You** should: store tokens as CI secrets (never in code or inputs), rotate keys
periodically (`rotate_key` / `rotateKey`), and revoke unused keys.

> **OIDC (roadmap):** GitHub/GitLab OIDC and cloud Workload Identity will let CI
> exchange a short-lived identity token for a CAVS credential, removing long-lived
> secrets. See [ROADMAP.md](ROADMAP.md).
