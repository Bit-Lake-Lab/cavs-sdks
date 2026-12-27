"use client";

import { useActionState } from "react";

import { createCredential } from "@/app/actions";
import { Check, Field, Submit } from "@/components/forms";
import type { CredentialCreated, Namespace } from "@bitlakelab/cav-dedup";

/**
 * Issue an S3 gateway credential.
 *
 * Its own component rather than the generic form because the secret comes back
 * exactly once and is never readable again: it has to be rendered where it lands,
 * and it must not be re-fetched on a refresh, because there is nothing to re-fetch.
 */
export function CredentialForm({
  domainId,
  namespaces,
}: {
  domainId: string;
  namespaces: Namespace[];
}) {
  const [state, formAction] = useActionState(createCredential, null);
  const created = state?.ok ? (state.data as CredentialCreated | undefined) : undefined;

  return (
    <div className="space-y-4">
      <form action={formAction} className="space-y-3">
        <input type="hidden" name="domainId" value={domainId} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name" name="name" placeholder="ci-runner" required />
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-muted">Namespace</span>
            <select
              name="namespace_id"
              className="w-full rounded-md border border-edge bg-ink px-3 py-2 text-sm text-white focus:border-accent-dim focus:outline-none"
            >
              <option value="">whole domain (not recommended)</option>
              {namespaces.map((ns) => (
                <option key={ns.id} value={ns.id}>
                  {ns.name}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-[11px] text-muted">
              A credential handed to one application should not be able to read every bucket in
              the domain.
            </span>
          </label>
          <Field
            label="Expires in days"
            name="expires_in_days"
            type="number"
            placeholder="90"
            hint="Blank or 0 means it never expires."
          />
        </div>
        <Check label="Read only" name="read_only" hint="Can restore, cannot ingest or delete." />
        <div className="flex flex-wrap items-center gap-3">
          <Submit>Issue credential</Submit>
          {state && !state.ok && (
            <span className="text-xs text-danger">
              {state.code ? `${state.code}: ` : ""}
              {state.message}
            </span>
          )}
        </div>
      </form>

      {created && (
        <div className="rounded-lg border border-warn/40 bg-warn/10 px-4 py-3">
          <p className="text-sm font-medium text-warn">
            Copy the secret now — it is shown once and cannot be retrieved again.
          </p>
          <dl className="mono mt-3 space-y-1.5 text-xs">
            <Row label="Access key id" value={created.credential.access_key_id} />
            <Row label="Secret access key" value={created.secret_access_key} />
            <Row label="S3 endpoint" value={created.endpoint} />
            <Row label="API endpoint" value={created.api_endpoint} />
          </dl>
          {created.warning && <p className="mt-3 text-[11px] text-muted">{created.warning}</p>}
        </div>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-wrap gap-2">
      <dt className="w-36 shrink-0 text-muted">{label}</dt>
      <dd className="break-key text-white">{value}</dd>
    </div>
  );
}
