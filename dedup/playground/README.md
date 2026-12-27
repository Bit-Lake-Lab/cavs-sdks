# CAVS Dedup Playground

A Next.js client for the **CAVS Deduplication Service**, built entirely on
[`@bitlakelab/cav-dedup`](../sdk). It exists to exercise the service the way a real
customer would: create a domain, create a namespace, push files at it, watch what
deduplication actually did, restore them, version them, delete them, and collect the
garbage afterwards.

## Setup

```bash
./run.sh
```

That is the whole thing. It installs both packages, builds the SDK if `dist/` is
missing or older than its sources, creates `.env.local` from the example if it is not
there, and starts the dev server on <http://localhost:3000>.

```bash
./run.sh          # dev server with hot reload (default)
./run.sh prod     # production build, then serve it
./run.sh check    # install, typecheck, test and build — no server
PORT=4000 ./run.sh
```

Then fill in `.env.local`: an access token (`cavs_pat_…`, `cavs_ci_…` or `cavs_repo_…`) with
`dedup:read` and `dedup:write` (add `dedup:admin` for the GC, key-rotation and export screens), and
`CAVS_ORG`, the slug or id of an organization entitled to dedup. Requires Node 18+. Until you do, the
app starts and shows a setup screen rather than failing.

<details>
<summary>Doing it by hand</summary>

```bash
cd dedup/sdk && npm ci && npm run build   # the app consumes the SDK from source
cd ../playground && npm ci
cp .env.example .env.local
npm run dev
```

Building the SDK first is not optional — skipping it is how you end up debugging the
app against a stale `dist/`.
</details>

## Where the token lives

Only on the server. `src/lib/dedup.ts` is marked `server-only`, so importing it from a
client component is a build error rather than a service-account key shipped to a
browser. Everything the UI does goes through a **server action** or a **route
handler**; the browser never holds a credential.

## What each screen does

**`/` — organization**
Entitlement and plan. Period usage (logical / unique / stored / deduplicated) beside
the current footprint, which is the number that is billed to *keep* rather than to
*move*. The domain list, a create form, and the chunker profiles a domain can be
created with.

**`/domains/[id]` — the deduplication boundary**
Live catalog and dead bytes awaiting collection. Restore read amplification with the
inputs behind it, and the server's own chunker advice. Namespaces (create, delete).
Garbage collection — dry run by default — with the run history. Packs, index
generations, encryption keys, S3 gateway credentials, tenant exports with their
costs, and a danger zone that lets the server's export-required refusal speak for
itself.

**`/namespaces/[id]` — objects**
Drag-and-drop upload with live progress, prefix-based folder browsing, download,
version history, and delete (whole key or one version).

## The two things worth trying

**Upload the same file twice.** The second pass sends the same bytes and stores none
of them — `unique_bytes` comes back `0` and the panel says so. That is deduplication
doing its whole job.

**Upload a large file, edit a few bytes near the *start*, upload it again.** Only the
changed region is new. Content-defined chunking means an insertion shifts bytes
without shifting every chunk boundary after it, which is exactly what fixed-size
chunking cannot do.

## How uploads and downloads are wired

Both are **route handlers**, not server actions, because an action would buffer the
whole file before the SDK ever saw it:

- `POST /api/objects?namespaceId=&key=` pipes `req.body` straight into
  `objects.put()`. The browser's `Content-Length` is forwarded so the server can
  check the plan's object-size limit and monthly allowance *before* ingesting —
  without it, an upload that should have been refused up front fails partway instead.
- `GET /api/objects/download?namespaceId=&key=&versionId=` forwards the restore
  stream, along with the `X-Cavs-Read-Amplification` and `X-Cavs-Packs-Touched`
  headers the engine reported.

The uploader uses `XMLHttpRequest` rather than `fetch` for one reason: it is still the
only way to get upload progress events in a browser.

## Scripts

`./run.sh` is the front door. The underlying npm scripts, if you want them directly:

```bash
npm run dev        # development server
npm run build      # production build
npm run start      # serve the production build
npm run typecheck  # tsc --noEmit
```

## License

Apache 2.0 — see [`../../LICENSE`](../../LICENSE).
