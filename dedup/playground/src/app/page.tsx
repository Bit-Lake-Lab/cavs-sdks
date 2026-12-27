import Link from "next/link";

import { createDomain } from "./actions";
import { ActionForm, Field, Select } from "@/components/forms";
import { Badge, Empty, ErrorNote, Note, Panel, Stat, StatGrid, Table, Td } from "@/components/ui";
import { dedup, describeError, isConfigured, orgId } from "@/lib/dedup";
import { bytes, count, dateTime, percent, ratio } from "@/lib/format";
import type { ChunkerProfile, Domain, Entitlement, OrgUsage } from "@bitlakelab/dedup-sdk";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  if (!isConfigured()) {
    return <Setup />;
  }

  const client = dedup();
  const org = orgId();

  // Settled, not all: a missing entitlement should not blank out the domain list.
  const [entitlementRes, usageRes, domainsRes, profilesRes] = await Promise.allSettled([
    client.organizations.entitlement(org),
    client.organizations.usage(org),
    client.organizations.listDomains(org),
    client.catalog.profileList(),
  ]);

  const entitlement = value<Entitlement>(entitlementRes);
  const usage = value<OrgUsage>(usageRes);
  const domains = value<Domain[]>(domainsRes) ?? [];
  const profiles = value<ChunkerProfile[]>(profilesRes) ?? [];
  const firstError = [entitlementRes, usageRes, domainsRes].find((r) => r.status === "rejected");

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Deduplication</h1>
        <p className="mt-1 text-sm text-muted">
          Organization <code className="text-white/80">{org}</code>
        </p>
      </div>

      {firstError?.status === "rejected" && (
        <ErrorNote error={describeError(firstError.reason)} />
      )}

      {entitlement && (
        <Panel
          title="Entitlement"
          subtitle="Whether this organization may use dedup, and on which plan."
        >
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <Badge tone={entitlement.active ? "good" : "bad"}>
              {entitlement.active ? "active" : "inactive"}
            </Badge>
            <span>{entitlement.plan?.name ?? "no plan"}</span>
            {entitlement.plan?.max_object_size_bytes ? (
              <span className="text-muted">
                max object {bytes(entitlement.plan.max_object_size_bytes)}
              </span>
            ) : null}
            {entitlement.plan?.max_logical_bytes_monthly ? (
              <span className="text-muted">
                monthly ingest allowance {bytes(entitlement.plan.max_logical_bytes_monthly)}
              </span>
            ) : null}
          </div>
        </Panel>
      )}

      {usage && (
        <Panel
          title="Usage"
          subtitle="What moved this period, and what is being kept right now."
        >
          <StatGrid cols={4}>
            <Stat label="Logical" value={bytes(usage.period_usage.logical_bytes)} hint="sent" />
            <Stat
              label="Unique"
              value={bytes(usage.period_usage.unique_bytes)}
              hint="not already held"
            />
            <Stat
              label="Stored"
              value={bytes(usage.period_usage.stored_bytes)}
              hint="after compression"
            />
            <Stat
              label="Deduplicated"
              value={percent(usage.period_usage.dedup_reduction_percent)}
              hint={bytes(usage.period_usage.deduped_bytes)}
              tone="good"
            />
          </StatGrid>

          <div className="mt-3">
            <StatGrid cols={4}>
              <Stat
                label="Kept (unique)"
                value={bytes(usage.current.unique_bytes)}
                hint="the tenant footprint that is billed"
              />
              <Stat label="Kept (stored)" value={bytes(usage.current.stored_bytes)} />
              <Stat label="Kept (logical)" value={bytes(usage.current.logical_bytes)} />
              <Stat label="Domains" value={count(usage.current.domains)} />
            </StatGrid>
          </div>

          <div className="mt-4">
            <Note>
              Deduplication savings and compression savings are kept as separate numbers on
              purpose. Collapsed into one figure they cannot answer the question that matters —
              whether the data shrank because it repeats, or because it compresses. Restore read
              amplification for the period is {ratio(usage.period_usage.restore_read_amplification)}.
            </Note>
          </div>
        </Panel>
      )}

      <Panel
        title="Domains"
        subtitle="A domain is the deduplication boundary: chunks are shared inside one and never across."
      >
        {domains.length === 0 ? (
          <Empty>No domains yet. Create one below.</Empty>
        ) : (
          <Table
            head={["Name", "Profile", "Storage", "Objects", "Logical", "Unique", "Stored", "Last ingest"]}
          >
            {domains.map((d) => (
              <tr key={d.id}>
                <Td>
                  <Link href={`/domains/${d.id}`} className="font-medium hover:text-accent">
                    {d.name}
                  </Link>
                  <div className="mono text-[11px] text-muted">{d.slug}</div>
                </Td>
                <Td className="mono text-xs">{d.chunker_profile}</Td>
                <Td>
                  <Badge tone={d.storage_mode === "byos" ? "good" : "default"}>
                    {d.storage_mode}
                  </Badge>
                </Td>
                <Td className="mono text-xs">{count(d.object_count)}</Td>
                <Td className="mono text-xs">{bytes(d.logical_bytes)}</Td>
                <Td className="mono text-xs">{bytes(d.unique_bytes)}</Td>
                <Td className="mono text-xs">{bytes(d.stored_bytes)}</Td>
                <Td className="text-xs text-muted">{dateTime(d.last_ingest_at)}</Td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>

      <Panel
        title="Create a domain"
        subtitle="The chunker profile is permanent — changing it later would stop new content deduplicating against everything already stored."
      >
        <ActionForm action={createDomain} submitLabel="Create domain">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name" name="name" placeholder="Build artifacts" required />
            <Field
              label="Slug"
              name="slug"
              placeholder="build-artifacts"
              hint="Derived from the name when left blank."
            />
            <Select
              label="Chunker profile"
              name="chunker_profile"
              options={[
                { value: "", label: "server default" },
                ...profiles.map((p) => ({
                  value: p.id,
                  label: `${p.id} — ${p.workload} (${bytes(p.average)} avg)`,
                })),
              ]}
              hint="Fixed for the domain's lifetime."
            />
            <Select
              label="Storage mode"
              name="storage_mode"
              options={[
                { value: "", label: "server default" },
                { value: "managed", label: "managed — CAVS holds the bucket" },
                { value: "byos", label: "byos — your own bucket" },
              ]}
            />
            <Field
              label="Storage connection id"
              name="storage_connection_id"
              hint="Required for byos. The connection is managed in the console."
            />
            <Field label="Key prefix" name="key_prefix" placeholder="cavs/" />
          </div>
        </ActionForm>
      </Panel>

      {profiles.length > 0 && (
        <Panel
          title="Chunker profiles"
          subtitle="Content-defined chunking: boundaries follow the content, so an insertion shifts bytes without shifting every chunk after it."
        >
          <Table head={["Profile", "Workload", "Min", "Average", "Max", "Normalization"]}>
            {profiles.map((p) => (
              <tr key={p.full_id}>
                <Td className="mono text-xs">{p.id}</Td>
                <Td className="text-xs">{p.workload}</Td>
                <Td className="mono text-xs">{bytes(p.minimum)}</Td>
                <Td className="mono text-xs">{bytes(p.average)}</Td>
                <Td className="mono text-xs">{bytes(p.maximum)}</Td>
                <Td className="mono text-xs">{p.normalization}</Td>
              </tr>
            ))}
          </Table>
        </Panel>
      )}
    </div>
  );
}

function value<T>(result: PromiseSettledResult<unknown>): T | undefined {
  return result.status === "fulfilled" ? (result.value as T) : undefined;
}

function Setup() {
  return (
    <Panel title="Configuration needed">
      <div className="space-y-3 text-sm">
        <p className="text-muted">
          Copy <code className="text-white">.env.example</code> to{" "}
          <code className="text-white">.env.local</code> and fill it in:
        </p>
        <pre className="mono overflow-x-auto rounded-lg border border-edge bg-ink px-4 py-3 text-xs">
          {`CAVS_API=https://cavsnode.com
CAVS_TOKEN=cavs_sk_...
CAVS_ORG=<your organization id>`}
        </pre>
        <p className="text-muted">
          The token is read only on the server. Restart <code className="text-white">next dev</code>{" "}
          after editing the file.
        </p>
      </div>
    </Panel>
  );
}
