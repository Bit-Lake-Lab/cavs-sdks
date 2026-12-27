import Link from "next/link";

import {
  cancelExport,
  createExport,
  createNamespace,
  deleteDomain,
  deleteNamespace,
  publishIndex,
  revokeCredential,
  rotateKeys,
  startGC,
} from "@/app/actions";
import { ActionForm, Check, Field, Select } from "@/components/forms";
import { CredentialForm } from "@/components/credential-form";
import { Badge, Crumbs, Empty, ErrorNote, Note, Panel, Stat, StatGrid, Table, Td } from "@/components/ui";
import { dedup, describeError } from "@/lib/dedup";
import { bytes, count, dateTime, percent, ratio } from "@/lib/format";
import type {
  CredentialList,
  Domain,
  DomainUsage,
  ExportRow,
  GCRun,
  IndexGeneration,
  KeyGeneration,
  Namespace,
  Pack,
} from "@bitlakelab/dedup-sdk";

export const dynamic = "force-dynamic";

export default async function DomainPage({
  params,
}: {
  params: Promise<{ domainId: string }>;
}) {
  const { domainId } = await params;
  const client = dedup();

  const [
    domainRes,
    usageRes,
    namespacesRes,
    packsRes,
    indexesRes,
    gcRes,
    keysRes,
    credentialsRes,
    exportsRes,
  ] = await Promise.allSettled([
    client.domains.get(domainId),
    client.domains.usage(domainId),
    client.domains.listNamespaces(domainId),
    client.domains.listPacks(domainId, { limit: 20 }),
    client.domains.listIndexes(domainId),
    client.domains.listGCRuns(domainId, { limit: 10 }),
    client.domains.listKeys(domainId),
    client.domains.listCredentials(domainId),
    client.domains.listExports(domainId),
  ]);

  if (domainRes.status === "rejected") {
    return (
      <div className="space-y-4">
        <Crumbs items={[{ label: "Domains", href: "/" }, { label: domainId }]} />
        <ErrorNote error={describeError(domainRes.reason)} />
      </div>
    );
  }

  const domain = domainRes.value as Domain;
  const usage = val<DomainUsage>(usageRes);
  const namespaces = val<Namespace[]>(namespacesRes) ?? [];
  const packs = val<Pack[]>(packsRes) ?? [];
  const indexes = val<IndexGeneration[]>(indexesRes) ?? [];
  const gcRuns = val<GCRun[]>(gcRes) ?? [];
  const keys = val<KeyGeneration[]>(keysRes) ?? [];
  const credentials = val<CredentialList>(credentialsRes);
  const exports = val<ExportRow[]>(exportsRes) ?? [];
  const hasVerifiedExport = exports.some((row) => row.complete && !row.export.dry_run);

  return (
    <div className="space-y-6">
      <Crumbs items={[{ label: "Domains", href: "/" }, { label: domain.name }]} />

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">{domain.name}</h1>
          <p className="mono mt-1 text-xs text-muted">
            {domain.slug} · {domain.chunker_profile} · {domain.codec} · {domain.encryption_mode}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone={domain.status === "active" ? "good" : "warn"}>{domain.status}</Badge>
          <Badge tone={domain.storage_mode === "byos" ? "good" : "default"}>
            {domain.storage_mode}
          </Badge>
          <Badge>index gen {domain.index_generation}</Badge>
        </div>
      </div>

      <StatGrid cols={5}>
        <Stat label="Objects" value={count(domain.object_count)} />
        <Stat label="Logical" value={bytes(domain.logical_bytes)} hint="what was sent" />
        <Stat label="Unique" value={bytes(domain.unique_bytes)} hint="distinct content" />
        <Stat label="Stored" value={bytes(domain.stored_bytes)} hint="in the bucket" />
        <Stat
          label="Dead"
          value={bytes(domain.dead_bytes)}
          hint="deleted, awaiting GC"
          tone={domain.dead_bytes > 0 ? "warn" : "default"}
        />
      </StatGrid>

      {usage && (
        <Panel title="Restore cost" subtitle="What a read actually fetches from the backend.">
          <StatGrid cols={4}>
            <Stat
              label="Read amplification"
              value={ratio(usage.read_amplification.ratio)}
              hint={usage.read_amplification.measured ? "measured" : "no restores this period"}
              tone={
                !usage.read_amplification.measured
                  ? "default"
                  : usage.read_amplification.ratio <= 2
                    ? "good"
                    : usage.read_amplification.ratio <= 8
                      ? "warn"
                      : "bad"
              }
            />
            <Stat label="Served" value={bytes(usage.read_amplification.restored_bytes)} />
            <Stat label="Fetched" value={bytes(usage.read_amplification.backend_bytes)} />
            <Stat label="Requests" value={count(usage.read_amplification.requests)} />
          </StatGrid>

          <div className="mt-4 space-y-3">
            <Note>{usage.read_amplification.assessment}</Note>

            <div className="rounded-lg border border-edge bg-ink/40 px-4 py-3">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-muted">Chunker advice:</span>
                <code className="text-white">{usage.chunker_advice.current_profile}</code>
                <span className="text-muted">→</span>
                <code
                  className={
                    usage.chunker_advice.actionable ? "text-warn" : "text-white/70"
                  }
                >
                  {usage.chunker_advice.recommended_profile}
                </code>
                {!usage.chunker_advice.confident && <Badge tone="warn">low confidence</Badge>}
              </div>
              <p className="mt-2 text-xs leading-relaxed text-muted">
                {usage.chunker_advice.reason}
              </p>
              {usage.chunker_advice.caveat && (
                <p className="mt-1.5 text-xs leading-relaxed text-warn/90">
                  {usage.chunker_advice.caveat}
                </p>
              )}
              <p className="mt-2 text-[11px] text-muted">
                A profile cannot be changed in place — it is fixed for the domain&apos;s lifetime,
                because changing it would stop new content deduplicating against everything
                already stored. Acting on this means a new domain and a migration.
              </p>
            </div>

            <StatGrid cols={4}>
              <Stat
                label="Dedup reduction"
                value={percent(usage.period_usage.dedup_reduction_percent)}
                hint="because the data repeats"
                tone="good"
              />
              <Stat
                label="Total reduction"
                value={percent(usage.period_usage.total_reduction_percent)}
                hint="dedup and compression together"
              />
              <Stat label="Live chunks" value={count(usage.catalog.live_chunks)} />
              <Stat
                label="Dead chunks"
                value={count(usage.catalog.dead_chunks)}
                hint={bytes(usage.catalog.dead_stored_bytes)}
                tone={usage.catalog.dead_chunks > 0 ? "warn" : "default"}
              />
            </StatGrid>
          </div>
        </Panel>
      )}

      <Panel
        title="Namespaces"
        subtitle="Logical buckets. A namespace bounds naming and versioning — not deduplication, which stays domain-wide."
      >
        {namespaces.length === 0 ? (
          <Empty>No namespaces yet.</Empty>
        ) : (
          <Table head={["Name", "Kind", "Versioning", "Objects", "Logical", "Created", ""]}>
            {namespaces.map((ns) => (
              <tr key={ns.id}>
                <Td>
                  <Link href={`/namespaces/${ns.id}`} className="font-medium hover:text-accent">
                    {ns.name}
                  </Link>
                </Td>
                <Td className="text-xs">{ns.kind}</Td>
                <Td>
                  {ns.versioning ? (
                    <Badge tone="good">on · keep {ns.retain_versions || "∞"}</Badge>
                  ) : (
                    <Badge>off</Badge>
                  )}
                </Td>
                <Td className="mono text-xs">{count(ns.object_count)}</Td>
                <Td className="mono text-xs">{bytes(ns.logical_bytes)}</Td>
                <Td className="text-xs text-muted">{dateTime(ns.created_at)}</Td>
                <Td>
                  <ActionForm
                    action={deleteNamespace}
                    submitLabel="Delete"
                    tone="danger"
                    hidden={{ namespaceId: ns.id, domainId }}
                  />
                </Td>
              </tr>
            ))}
          </Table>
        )}

        <div className="mt-5 border-t border-edge pt-5">
          <ActionForm action={createNamespace} submitLabel="Create namespace" hidden={{ domainId }}>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Name" name="name" placeholder="assets" required />
              <Field label="Kind" name="kind" placeholder="bucket" />
              <Field
                label="Retain versions"
                name="retain_versions"
                type="number"
                placeholder="0"
                hint="0 keeps every version."
              />
            </div>
            <Check
              label="Versioning"
              name="versioning"
              hint="With versioning on, deleting a key writes a marker instead of removing it, and the history survives."
            />
          </ActionForm>
        </div>
      </Panel>

      <Panel
        title="Garbage collection"
        subtitle="Deleting an object never deletes chunks — whether those bytes are still needed is this job's decision."
      >
        <ActionForm action={startGC} submitLabel="Run" hidden={{ domainId }}>
          <Check
            label="Dry run"
            name="dryRun"
            defaultChecked
            hint="Reports what would be collected without deleting anything. Leave this on unless you mean it."
          />
          <Check
            label="Compact packs"
            name="compact"
            hint="Rewrites packs to reclaim dead space. This spends real money on reads and writes."
          />
        </ActionForm>

        <div className="mt-5">
          {gcRuns.length === 0 ? (
            <Empty>No runs yet.</Empty>
          ) : (
            <Table
              head={["Started", "Gen", "Mode", "Status", "Scanned", "Tombstoned", "Reclaimed", "Violations"]}
            >
              {gcRuns.map((run) => (
                <tr key={run.id}>
                  <Td className="text-xs text-muted">{dateTime(run.started_at)}</Td>
                  <Td className="mono text-xs">{run.generation}</Td>
                  <Td>
                    <Badge tone={run.dry_run ? "default" : "warn"}>
                      {run.dry_run ? "dry run" : "live"}
                    </Badge>
                  </Td>
                  <Td className="text-xs">{run.status}</Td>
                  <Td className="mono text-xs">{count(run.manifests_scanned)}</Td>
                  <Td className="mono text-xs">{count(run.chunks_tombstoned)}</Td>
                  <Td className="mono text-xs">{bytes(run.bytes_reclaimed)}</Td>
                  <Td className="mono text-xs">
                    {run.safety_violations > 0 ? (
                      <span className="text-danger">{run.safety_violations}</span>
                    ) : (
                      "0"
                    )}
                  </Td>
                </tr>
              ))}
            </Table>
          )}
        </div>
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel
          title="Packs"
          subtitle="Chunks are grouped into packs so a bucket holds thousands of objects, not billions."
        >
          {packs.length === 0 ? (
            <Empty>No packs yet.</Empty>
          ) : (
            <Table head={["Pack", "State", "Chunks", "Live", "Stored"]}>
              {packs.map((p) => (
                <tr key={p.id}>
                  <Td className="mono break-key text-[11px]">{p.object_key}</Td>
                  <Td>
                    <Badge tone={p.state === "tombstoned" ? "warn" : "good"}>{p.state}</Badge>
                  </Td>
                  <Td className="mono text-xs">{count(p.chunk_count)}</Td>
                  <Td className="mono text-xs">{count(p.live_chunks)}</Td>
                  <Td className="mono text-xs">{bytes(p.stored_bytes)}</Td>
                </tr>
              ))}
            </Table>
          )}
        </Panel>

        <Panel
          title="Index generations"
          subtitle="Immutable, and rebuildable from the packs alone — the placement catalog is never the only copy."
          actions={
            <ActionForm action={publishIndex} submitLabel="Publish" hidden={{ domainId }} />
          }
        >
          {indexes.length === 0 ? (
            <Empty>No generations published.</Empty>
          ) : (
            <Table head={["Gen", "Status", "Segments", "Chunks", "Published"]}>
              {indexes.map((g) => (
                <tr key={g.id}>
                  <Td className="mono text-xs">{g.generation}</Td>
                  <Td className="text-xs">{g.status}</Td>
                  <Td className="mono text-xs">{count(g.segment_count)}</Td>
                  <Td className="mono text-xs">{count(g.chunk_count)}</Td>
                  <Td className="text-xs text-muted">{dateTime(g.published_at)}</Td>
                </tr>
              ))}
            </Table>
          )}
        </Panel>
      </div>

      <Panel
        title="Encryption keys"
        subtitle="Per-tenant envelope encryption, applied after deduplication so content can still be shared within the domain."
      >
        <div className="flex flex-wrap gap-6">
          <ActionForm action={rotateKeys} submitLabel="Rotate" hidden={{ domainId }}>
            <Select
              label="Mode"
              name="mode"
              options={[
                { value: "wrapping", label: "wrapping — re-wrap the data keys" },
                { value: "data", label: "data — new data key for new content" },
              ]}
            />
          </ActionForm>
        </div>
        <div className="mt-5">
          {keys.length === 0 ? (
            <Empty>No key generations.</Empty>
          ) : (
            <Table head={["Gen", "Suite", "Status", "Created", "Retired"]}>
              {keys.map((k) => (
                <tr key={k.id}>
                  <Td className="mono text-xs">{k.generation}</Td>
                  <Td className="mono text-xs">{k.suite}</Td>
                  <Td>
                    <Badge tone={k.status === "active" ? "good" : "default"}>{k.status}</Badge>
                  </Td>
                  <Td className="text-xs text-muted">{dateTime(k.created_at)}</Td>
                  <Td className="text-xs text-muted">{dateTime(k.retired_at)}</Td>
                </tr>
              ))}
            </Table>
          )}
        </div>
      </Panel>

      <Panel
        title="S3 gateway credentials"
        subtitle="An existing S3 application adopts CAVS by changing its endpoint and credentials — nothing else."
      >
        {credentials && credentials.credentials.length > 0 ? (
          <Table head={["Name", "Access key", "Scope", "Mode", "Status", "Last used", ""]}>
            {credentials.credentials.map((c) => (
              <tr key={c.id}>
                <Td className="text-sm">{c.name}</Td>
                <Td className="mono break-key text-[11px]">{c.access_key_id}</Td>
                <Td className="text-xs">{c.namespace_id ? "namespace" : "whole domain"}</Td>
                <Td>
                  <Badge tone={c.read_only ? "default" : "warn"}>
                    {c.read_only ? "read only" : "read/write"}
                  </Badge>
                </Td>
                <Td className="text-xs">{c.status}</Td>
                <Td className="text-xs text-muted">{dateTime(c.last_used_at)}</Td>
                <Td>
                  <ActionForm
                    action={revokeCredential}
                    submitLabel="Revoke"
                    tone="danger"
                    hidden={{ domainId, credentialId: c.id }}
                  />
                </Td>
              </tr>
            ))}
          </Table>
        ) : (
          <Empty>No credentials issued.</Empty>
        )}

        {credentials && (
          <p className="mono mt-4 text-[11px] text-muted">
            S3 endpoint: {credentials.endpoint} · API: {credentials.api_endpoint}
          </p>
        )}

        <div className="mt-5 border-t border-edge pt-5">
          <CredentialForm domainId={domainId} namespaces={namespaces} />
        </div>
      </Panel>

      <Panel
        title="Exports"
        subtitle="The way out: a plain, verifiable copy of the domain in someone else's bucket."
      >
        <ActionForm action={createExport} submitLabel="Start export" hidden={{ domainId }}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Destination"
              name="destination"
              placeholder="s3://my-bucket/cavs-export"
              required
            />
            <Select
              label="Namespace"
              name="namespace_id"
              options={[
                { value: "", label: "whole domain" },
                ...namespaces.map((ns) => ({ value: ns.id, label: ns.name })),
              ]}
            />
          </div>
          <Check
            label="Dry run"
            name="dry_run"
            defaultChecked
            hint="Prices the export without moving anything. Run this first — a real export spends money on reads, egress and writes."
          />
          <Check label="Include versions" name="include_versions" />
        </ActionForm>

        <div className="mt-5">
          {exports.length === 0 ? (
            <Empty>No exports yet.</Empty>
          ) : (
            <Table head={["Started", "Destination", "Mode", "Status", "Progress", "Cost", ""]}>
              {exports.map((row) => (
                <tr key={row.export.id}>
                  <Td className="text-xs text-muted">{dateTime(row.export.created_at)}</Td>
                  <Td className="mono break-key text-[11px]">{row.export.destination}</Td>
                  <Td>
                    <Badge tone={row.export.dry_run ? "default" : "good"}>
                      {row.export.dry_run ? "dry run" : "live"}
                    </Badge>
                  </Td>
                  <Td className="text-xs">
                    {row.export.status}
                    {row.complete && (
                      <>
                        {" "}
                        <Badge tone="good">verified copy</Badge>
                      </>
                    )}
                  </Td>
                  <Td className="mono text-xs">
                    {count(row.export.objects_done)}/{count(row.export.objects_total)}
                    {row.export.objects_failed > 0 && (
                      <span className="text-danger"> · {row.export.objects_failed} failed</span>
                    )}
                  </Td>
                  <Td className="mono text-xs">{formatCost(row)}</Td>
                  <Td>
                    {["running", "pending", "queued"].includes(row.export.status) && (
                      <ActionForm
                        action={cancelExport}
                        submitLabel="Cancel"
                        tone="danger"
                        hidden={{ domainId, exportId: row.export.id }}
                      />
                    )}
                  </Td>
                </tr>
              ))}
            </Table>
          )}
        </div>
      </Panel>

      <Panel title="Danger zone">
        <div className="space-y-3">
          <Note>
            Deleting a domain is refused unless it has a complete, verified export. Once garbage
            collection releases the chunks, the data cannot be reconstructed outside CAVS — so the
            check is on by default, and forcing past it is a statement that no copy is needed.
            {hasVerifiedExport
              ? " This domain has a verified export."
              : " This domain has no verified export."}
          </Note>
          <ActionForm
            action={deleteDomain}
            submitLabel="Delete domain"
            tone="danger"
            hidden={{ domainId }}
          >
            <Check
              label="Force — delete without a verified copy"
              name="force"
              hint="Leave this off to let the server refuse. The refusal tells you what to do instead."
            />
          </ActionForm>
        </div>
      </Panel>
    </div>
  );
}

function val<T>(result: PromiseSettledResult<unknown>): T | undefined {
  return result.status === "fulfilled" ? (result.value as T) : undefined;
}

function formatCost(row: ExportRow): string {
  if (!row.cost) return "—";
  const entries = Object.values(row.cost);
  if (entries.length === 0) return "—";
  const cheapest = entries.reduce((a, b) => (a.total_usd <= b.total_usd ? a : b));
  return `$${cheapest.total_usd.toFixed(2)} (${cheapest.provider})`;
}
