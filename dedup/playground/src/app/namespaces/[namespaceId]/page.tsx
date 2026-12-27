import Link from "next/link";

import { deleteObject, updateNamespace } from "@/app/actions";
import { ActionForm, Check, Field } from "@/components/forms";
import { Uploader } from "@/components/uploader";
import { Badge, Crumbs, Empty, ErrorNote, Note, Panel, Stat, StatGrid, Table, Td } from "@/components/ui";
import { dedup, describeError } from "@/lib/dedup";
import { bytes, count, dateTime } from "@/lib/format";
import type { ListObjectsResult, ListVersionsResult, NamespaceDetail } from "@bitlakelab/dedup-sdk";

export const dynamic = "force-dynamic";

export default async function NamespacePage({
  params,
  searchParams,
}: {
  params: Promise<{ namespaceId: string }>;
  searchParams: Promise<{ prefix?: string; key?: string }>;
}) {
  const { namespaceId } = await params;
  const { prefix = "", key: inspectKey } = await searchParams;
  const client = dedup();

  const [detailRes, listRes] = await Promise.allSettled([
    client.namespaces.get(namespaceId),
    // A delimiter turns the flat key space into folders, which is the only way to
    // browse a namespace holding more keys than a page can show.
    client.objects.list({ namespaceId, prefix, delimiter: "/", limit: 200 }),
  ]);

  if (detailRes.status === "rejected") {
    return (
      <div className="space-y-4">
        <Crumbs items={[{ label: "Domains", href: "/" }, { label: namespaceId }]} />
        <ErrorNote error={describeError(detailRes.reason)} />
      </div>
    );
  }

  const detail = detailRes.value as NamespaceDetail;
  const ns = detail.namespace;
  const listing =
    listRes.status === "fulfilled"
      ? (listRes.value as ListObjectsResult)
      : { objects: [], common_prefixes: [], truncated: false, next_start_after: "" };

  // Only fetched when a key is being inspected, so browsing costs one request.
  let versions: ListVersionsResult | undefined;
  let versionsError: unknown;
  if (inspectKey) {
    try {
      versions = await client.objects.listVersions({ namespaceId, key: inspectKey });
    } catch (err) {
      versionsError = err;
    }
  }

  const here = `/namespaces/${namespaceId}`;

  return (
    <div className="space-y-6">
      <Crumbs
        items={[
          { label: "Domains", href: "/" },
          { label: "Domain", href: `/domains/${ns.domain_id}` },
          { label: ns.name },
        ]}
      />

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">{ns.name}</h1>
          <p className="mono mt-1 text-xs text-muted">
            {ns.kind} · {ns.id}
          </p>
        </div>
        <Badge tone={ns.versioning ? "good" : "default"}>
          versioning {ns.versioning ? "on" : "off"}
        </Badge>
      </div>

      <StatGrid cols={3}>
        <Stat label="Objects" value={count(detail.object_count)} />
        <Stat label="Logical" value={bytes(ns.logical_bytes)} hint="what was sent into this bucket" />
        <Stat
          label="Retain versions"
          value={ns.versioning ? ns.retain_versions || "∞" : "—"}
          hint={ns.versioning ? "0 keeps every version" : "versioning is off"}
        />
      </StatGrid>

      <Panel
        title="Upload"
        subtitle="The body streams from the browser through this app into the chunker — never buffered whole."
      >
        <Uploader namespaceId={namespaceId} prefix={prefix} />
        <div className="mt-4">
          <Note>
            Upload the same file twice to see the point of the service: the second pass sends the
            same bytes and stores none of them, because every chunk is already held. Upload a
            slightly edited version of a large file to see the other half — content-defined
            chunking means an insertion near the start does not invalidate everything after it.
          </Note>
        </div>
      </Panel>

      <Panel
        title="Objects"
        subtitle={prefix ? `Prefix: ${prefix}` : "Every key in this namespace."}
        actions={
          prefix ? (
            <Link
              href={here}
              className="rounded-md border border-edge px-3 py-1.5 text-xs hover:border-accent-dim hover:text-accent"
            >
              Clear prefix
            </Link>
          ) : null
        }
      >
        {listRes.status === "rejected" && (
          <div className="mb-4">
            <ErrorNote error={describeError(listRes.reason)} />
          </div>
        )}

        {listing.common_prefixes.length > 0 && (
          <ul className="mb-4 flex flex-wrap gap-2">
            {listing.common_prefixes.map((cp) => (
              <li key={cp}>
                <Link
                  href={`${here}?prefix=${encodeURIComponent(cp)}`}
                  className="mono inline-flex items-center gap-1.5 rounded-md border border-edge px-3 py-1.5 text-xs hover:border-accent-dim hover:text-accent"
                >
                  <span className="text-muted">▸</span>
                  {cp}
                </Link>
              </li>
            ))}
          </ul>
        )}

        {listing.objects.length === 0 ? (
          <Empty>No objects here yet. Upload one above.</Empty>
        ) : (
          <Table head={["Key", "Size", "Type", "Version", "Created", "Actions"]}>
            {listing.objects.map((obj) => (
              <tr key={obj.id} className={obj.delete_marker ? "opacity-50" : ""}>
                <Td>
                  <span className="mono break-key text-xs">{obj.key}</span>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {obj.delete_marker && <Badge tone="warn">delete marker</Badge>}
                    {obj.legal_hold && <Badge tone="bad">legal hold</Badge>}
                  </div>
                </Td>
                <Td className="mono text-xs">{bytes(obj.logical_size)}</Td>
                <Td className="text-xs text-muted">{obj.content_type ?? "—"}</Td>
                <Td className="mono text-[11px] text-muted">{obj.version_id.slice(0, 8)}</Td>
                <Td className="text-xs text-muted">{dateTime(obj.created_at)}</Td>
                <Td>
                  <div className="flex flex-wrap items-center gap-2">
                    {!obj.delete_marker && (
                      <a
                        href={`/api/objects/download?namespaceId=${encodeURIComponent(namespaceId)}&key=${encodeURIComponent(obj.key)}`}
                        className="rounded-md border border-edge px-2.5 py-1 text-xs hover:border-accent-dim hover:text-accent"
                      >
                        Download
                      </a>
                    )}
                    <Link
                      href={`${here}?prefix=${encodeURIComponent(prefix)}&key=${encodeURIComponent(obj.key)}`}
                      className="rounded-md border border-edge px-2.5 py-1 text-xs hover:border-accent-dim hover:text-accent"
                    >
                      Versions
                    </Link>
                    <ActionForm
                      action={deleteObject}
                      submitLabel="Delete"
                      tone="danger"
                      hidden={{ namespaceId, key: obj.key }}
                    />
                  </div>
                </Td>
              </tr>
            ))}
          </Table>
        )}

        {listing.truncated && (
          <p className="mt-4 text-xs text-muted">
            Truncated at 200 keys. Narrow the prefix to see the rest.
          </p>
        )}
      </Panel>

      {inspectKey && (
        <Panel
          title="Version history"
          subtitle={inspectKey}
          actions={
            <Link
              href={`${here}?prefix=${encodeURIComponent(prefix)}`}
              className="rounded-md border border-edge px-3 py-1.5 text-xs hover:border-accent-dim hover:text-accent"
            >
              Close
            </Link>
          }
        >
          {versionsError ? (
            <ErrorNote error={describeError(versionsError)} />
          ) : !versions || versions.versions.length === 0 ? (
            <Empty>No versions recorded.</Empty>
          ) : (
            <>
              <Table head={["Version", "Current", "Size", "BLAKE3", "Created", "Actions"]}>
                {versions.versions.map((v) => (
                  <tr key={v.id}>
                    <Td className="mono text-[11px]">{v.version_id}</Td>
                    <Td>
                      {v.delete_marker ? (
                        <Badge tone="warn">delete marker</Badge>
                      ) : v.is_current ? (
                        <Badge tone="good">current</Badge>
                      ) : (
                        <Badge>older</Badge>
                      )}
                    </Td>
                    <Td className="mono text-xs">{bytes(v.logical_size)}</Td>
                    <Td className="mono break-key text-[10px] text-muted">
                      {v.content_blake3?.slice(0, 24) ?? "—"}
                    </Td>
                    <Td className="text-xs text-muted">{dateTime(v.created_at)}</Td>
                    <Td>
                      <div className="flex flex-wrap items-center gap-2">
                        {!v.delete_marker && (
                          <a
                            href={`/api/objects/download?namespaceId=${encodeURIComponent(namespaceId)}&key=${encodeURIComponent(inspectKey)}&versionId=${encodeURIComponent(v.version_id)}`}
                            className="rounded-md border border-edge px-2.5 py-1 text-xs hover:border-accent-dim hover:text-accent"
                          >
                            Download
                          </a>
                        )}
                        <ActionForm
                          action={deleteObject}
                          submitLabel="Delete version"
                          tone="danger"
                          hidden={{ namespaceId, key: inspectKey, versionId: v.version_id }}
                        />
                      </div>
                    </Td>
                  </tr>
                ))}
              </Table>
              <div className="mt-4">
                <Note>
                  Two versions with the same BLAKE3 are the same content stored once. Deleting a
                  version removes only the reference — the chunks stay until garbage collection
                  finds that nothing else in the domain points at them.
                </Note>
              </div>
            </>
          )}
        </Panel>
      )}

      <Panel title="Namespace settings">
        <ActionForm action={updateNamespace} submitLabel="Save" hidden={{ namespaceId }}>
          <Check
            label="Versioning"
            name="versioning"
            defaultChecked={ns.versioning}
            hint="On, a delete writes a marker and keeps the history. Off, the key is removed outright."
          />
          <Field
            label="Retain versions"
            name="retain_versions"
            type="number"
            defaultValue={ns.retain_versions}
            hint="0 keeps every version."
          />
        </ActionForm>
      </Panel>
    </div>
  );
}
