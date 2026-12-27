# CAVS Dedup

Client tooling for the **CAVS Deduplication Service** — the storage data plane that
sits between an application and its object storage, splitting content into
content-defined chunks, storing each distinct chunk once, and keeping the manifests,
packs, indexes and versions that make that reversible.

| | |
|---|---|
| [`sdk/`](./sdk) | `@bitlakelab/dedup-sdk` — the TypeScript SDK. Control plane *and* data plane. |
| [`playground/`](./playground) | A Next.js client built on the SDK, for exercising the service end to end. |

This is separate from [`../typescript`](../typescript) (`@bitlakelab/cavs-hub`), which
talks to CAVS Hub's artifact API. Different service, different endpoints: Hub deals in
named artifact versions, dedup deals in domains, namespaces and object keys — and
unlike the artifact API, it can delete.

## Where the API lives

The dedup service is mounted on the Hub at `/api/v1/dedup`. Both the SDK and the CAVS
console reach the same handlers, so what a customer's script sees and what the console
shows cannot drift apart.

## Getting started

```bash
cd sdk && npm ci && npm run build
cd ../playground && npm ci && cp .env.example .env.local && npm run dev
```

See each directory's README for details.
