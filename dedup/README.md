# CAVS Dedup

Client tooling for the **CAVS Deduplication Service** — the storage data plane that
sits between an application and its object storage, splitting content into
content-defined chunks, storing each distinct chunk once, and keeping the manifests,
packs, indexes and versions that make that reversible.

| | |
|---|---|
| [`sdk/`](./sdk) | `@bitlakelab/cav-dedup` — the TypeScript SDK. Control plane *and* data plane. |
| [`playground/`](./playground) | A Next.js client built on the SDK, for exercising the service end to end. |

This is separate from [`../typescript`](../typescript) (`@bitlakelab/cav-hub`), which
talks to CAVS Hub's artifact API. Different service, different endpoints: Hub deals in
named artifact versions, dedup deals in domains, namespaces and object keys — and
unlike the artifact API, it can delete.

## Where the API lives

The dedup service is mounted on the Hub at `/api/v1/dedup`. Both the SDK and the CAVS
console reach the same handlers, so what a customer's script sees and what the console
shows cannot drift apart.

## Install

```bash
npm install @bitlakelab/cav-dedup      # Node 18+
```

You need a CAVS Hub with the dedup service, an organization entitled to it, and an access token
with `dedup:*` scopes; see [`sdk/README.md`](sdk/README.md#authentication).

## Working on this directory

```bash
cd sdk && npm ci && npm run build
cd ../playground && npm ci && cp .env.example .env.local && npm run dev
```

See each directory's README for details.

## License

Apache 2.0, see [`../LICENSE`](../LICENSE).
