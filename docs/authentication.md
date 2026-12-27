# Authentication

CAVS SDKs authenticate with a bearer token:

```
Authorization: Bearer <token>
```

## Token types

| Prefix | Meaning | Use |
|---|---|---|
| `cavs_ci_` | **CI token** (no user): authorized by its scopes alone | pipelines, CI, SDKs — **recommended** |
| `cavs_repo_` | **Repository token**: bound to one repository | a job that touches a single repository |
| `cavs_pat_` | **Personal access token**: acts as the user who made it (their role ∩ its scopes) | interactive / local |

Create a token in the CAVS dashboard (**Organization settings → Tokens**) with the least scopes
it needs. The secret is shown **once**: store it as a CI secret.

## Providing the token

Resolution order in every SDK: **explicit argument → `$CAVS_TOKEN`**.

```bash
export CAVS_TOKEN=cavs_ci_...
export CAVS_API=https://cavsnode.com     # or your self-hosted Hub
```

```python
from cav_hub import CAVS
client = CAVS.from_env()                  # or CAVS(token="cavs_ci_...")
```

```ts
import { CAVS } from "@bitlakelab/cav-hub";
const client = CAVS.fromEnv();            // or new CAVS({ token: "cavs_ci_..." })
```

## Scopes

Grant the minimum required:

| Scope | Allows |
|---|---|
| `repo:read` | download artifacts and read repositories, snapshots and releases |
| `repo:write` | everything `repo:read` allows, plus uploads, snapshots and releases |
| `repo:admin` | everything `repo:write` allows, plus repository settings, members and deletion |
| `org:read` | read the organization |
| `usage:read` | read usage and storage figures |
| `dedup:read`, `dedup:write`, `dedup:admin` | the deduplication service ([`dedup/sdk`](../dedup/sdk/README.md#authentication)) |

Typical roles:

- **Training or release pipeline**: `repo:write`.
- **Deploy pipeline**: `repo:read`.

A `repo:write` token cannot create repositories: create the project on the Hub first.

## Service accounts and runs

The SDKs carry `service_accounts` / `serviceAccounts` and `runs` clients that follow
[`../CONTRACT.md`](../CONTRACT.md). The Hub does not serve those endpoints yet, so the calls answer
`404` until it does; use CI tokens in the meantime.

## Security do's & don'ts

The SDKs enforce these (see [`../CONTRACT.md`](../CONTRACT.md) §2):

- Tokens are **redacted** from `repr`/`toString`, logs and exceptions (e.g. `cavs_ci_…abcd`).
- Presigned URLs and full request headers are **never** logged.
- TLS is validated; a custom CA is honoured via `CAVS_CA_BUNDLE`.
- Every downloaded object is verified (`sha256 == oid`) before it is written.
- Directory expansion guards against path traversal; temp files are cleaned up on failure.
- `Retry-After` is respected.

**You** should: store tokens as CI secrets (never in code or inputs), rotate tokens
periodically, and revoke unused ones.

> **OIDC (roadmap):** GitHub/GitLab OIDC and cloud Workload Identity will let CI
> exchange a short-lived identity token for a CAVS credential, removing long-lived
> secrets. See [ROADMAP.md](ROADMAP.md).
