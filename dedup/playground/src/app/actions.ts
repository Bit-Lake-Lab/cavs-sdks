"use server";

import { revalidatePath } from "next/cache";

import { dedup, describeError, orgId } from "@/lib/dedup";

/**
 * Every control-plane mutation the playground can perform.
 *
 * These return a result object instead of throwing, so a failed call renders the
 * server's own message — including the 409 that refuses to delete a domain with no
 * verified export — rather than an error page that loses it.
 */

export type ActionState =
  | { ok: true; message: string; data?: unknown }
  | { ok: false; message: string; code?: string; requestId?: string }
  | null;

function fail(err: unknown): ActionState {
  const described = describeError(err);
  return { ok: false, ...described };
}

function str(form: FormData, name: string): string {
  return String(form.get(name) ?? "").trim();
}

function num(form: FormData, name: string): number | undefined {
  const raw = str(form, name);
  if (!raw) return undefined;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : undefined;
}

// --- domains ---------------------------------------------------------------

export async function createDomain(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const name = str(form, "name");
    if (!name) return { ok: false, message: "A name is required." };
    const slug = str(form, "slug") || name.toLowerCase().replace(/[^a-z0-9]+/g, "-");

    const domain = await dedup().organizations.createDomain(orgId(), {
      name,
      slug,
      chunker_profile: str(form, "chunker_profile") || undefined,
      codec: str(form, "codec") || undefined,
      encryption_mode: str(form, "encryption_mode") || undefined,
      storage_mode: (str(form, "storage_mode") || undefined) as "managed" | "byos" | undefined,
      storage_connection_id: str(form, "storage_connection_id") || undefined,
      key_prefix: str(form, "key_prefix") || undefined,
      pack_target_bytes: num(form, "pack_target_bytes"),
      pack_max_bytes: num(form, "pack_max_bytes"),
    });

    revalidatePath("/");
    return { ok: true, message: `Domain ${domain.name} created.`, data: domain };
  } catch (err) {
    return fail(err);
  }
}

export async function updateDomain(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const id = str(form, "domainId");
    await dedup().domains.update(id, {
      name: str(form, "name") || undefined,
      pack_target_bytes: num(form, "pack_target_bytes"),
      pack_max_bytes: num(form, "pack_max_bytes"),
      status: str(form, "status") || undefined,
    });
    revalidatePath(`/domains/${id}`);
    return { ok: true, message: "Domain updated." };
  } catch (err) {
    return fail(err);
  }
}

/**
 * Delete a domain.
 *
 * Without `force`, the server refuses unless a complete verified export exists —
 * once garbage collection releases the chunks the data cannot be reconstructed
 * outside CAVS. The refusal is surfaced verbatim; the force checkbox is the
 * "I know there is no copy" acknowledgement, not a retry button.
 */
export async function deleteDomain(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const id = str(form, "domainId");
    await dedup().domains.delete(id, { force: form.get("force") === "on" });
    revalidatePath("/");
    return { ok: true, message: "Domain marked for deletion." };
  } catch (err) {
    return fail(err);
  }
}

// --- namespaces ------------------------------------------------------------

export async function createNamespace(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const domainId = str(form, "domainId");
    const name = str(form, "name");
    if (!name) return { ok: false, message: "A name is required." };

    const ns = await dedup().domains.createNamespace(domainId, {
      name,
      kind: str(form, "kind") || undefined,
      versioning: form.get("versioning") === "on",
      retain_versions: num(form, "retain_versions"),
    });

    revalidatePath(`/domains/${domainId}`);
    return { ok: true, message: `Namespace ${ns.name} created.`, data: ns };
  } catch (err) {
    return fail(err);
  }
}

export async function updateNamespace(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const id = str(form, "namespaceId");
    await dedup().namespaces.update(id, {
      versioning: form.get("versioning") === "on",
      retain_versions: num(form, "retain_versions"),
    });
    revalidatePath(`/namespaces/${id}`);
    return { ok: true, message: "Namespace updated." };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteNamespace(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const id = str(form, "namespaceId");
    const domainId = str(form, "domainId");
    const res = await dedup().namespaces.delete(id);
    revalidatePath(`/domains/${domainId}`);
    return { ok: true, message: res.note ?? "Namespace deleting." };
  } catch (err) {
    return fail(err);
  }
}

// --- objects ---------------------------------------------------------------

/**
 * Delete an object, or one of its versions.
 *
 * Upload goes through a route handler so the body can stream; a delete is a control-
 * plane call with no body, so an action is the simpler fit.
 */
export async function deleteObject(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const namespaceId = str(form, "namespaceId");
    const key = str(form, "key");
    const versionId = str(form, "versionId") || undefined;

    const res = await dedup().objects.delete({ namespaceId, key, versionId });
    revalidatePath(`/namespaces/${namespaceId}`);

    if (res.delete_marker) {
      return {
        ok: true,
        message: `Delete marker written for ${key} — versioning kept the history.`,
      };
    }
    if (res.versions_deleted !== undefined) {
      return { ok: true, message: `Deleted ${key} (${res.versions_deleted} version(s)).` };
    }
    return { ok: true, message: `Deleted version ${res.version_id} of ${key}.` };
  } catch (err) {
    return fail(err);
  }
}

// --- garbage collection ----------------------------------------------------

export async function startGC(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const domainId = str(form, "domainId");
    const dryRun = form.get("dryRun") === "on";
    const run = await dedup().domains.startGC(domainId, {
      dryRun,
      compact: form.get("compact") === "on",
    });
    revalidatePath(`/domains/${domainId}`);
    return {
      ok: true,
      message: dryRun
        ? `Dry run started (generation ${run.generation}) — nothing will be deleted.`
        : `Collection started (generation ${run.generation}).`,
      data: run,
    };
  } catch (err) {
    return fail(err);
  }
}

// --- indexes and keys ------------------------------------------------------

export async function publishIndex(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const domainId = str(form, "domainId");
    const gen = await dedup().domains.publishIndex(domainId);
    revalidatePath(`/domains/${domainId}`);
    return { ok: true, message: `Index generation ${gen.generation} published.` };
  } catch (err) {
    return fail(err);
  }
}

export async function rotateKeys(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const domainId = str(form, "domainId");
    const mode = (str(form, "mode") || "wrapping") as "wrapping" | "data";
    await dedup().domains.rotateKeys(domainId, mode);
    revalidatePath(`/domains/${domainId}`);
    return { ok: true, message: `Rotated the ${mode} key.` };
  } catch (err) {
    return fail(err);
  }
}

// --- S3 gateway credentials ------------------------------------------------

export async function createCredential(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const domainId = str(form, "domainId");
    const created = await dedup().domains.createCredential(domainId, {
      name: str(form, "name") || "playground",
      namespace_id: str(form, "namespace_id") || undefined,
      read_only: form.get("read_only") === "on",
      expires_in_days: num(form, "expires_in_days"),
    });
    revalidatePath(`/domains/${domainId}`);
    // The secret is returned once and never again, so it is handed straight back to
    // the page that asked for it — and nowhere else.
    return {
      ok: true,
      message: "Credential created. The secret is shown once and cannot be retrieved again.",
      data: created,
    };
  } catch (err) {
    return fail(err);
  }
}

export async function revokeCredential(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const domainId = str(form, "domainId");
    await dedup().domains.revokeCredential(domainId, str(form, "credentialId"));
    revalidatePath(`/domains/${domainId}`);
    return { ok: true, message: "Credential revoked." };
  } catch (err) {
    return fail(err);
  }
}

// --- exports: the way out --------------------------------------------------

export async function createExport(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const domainId = str(form, "domainId");
    const dryRun = form.get("dry_run") === "on";
    const created = await dedup().domains.createExport(domainId, {
      destination: str(form, "destination"),
      dry_run: dryRun,
      include_versions: form.get("include_versions") === "on",
      namespace_id: str(form, "namespace_id") || undefined,
    });
    revalidatePath(`/domains/${domainId}`);
    return {
      ok: true,
      message: dryRun
        ? "Dry run started — it prices the export without moving anything."
        : "Export started.",
      data: created,
    };
  } catch (err) {
    return fail(err);
  }
}

export async function cancelExport(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const domainId = str(form, "domainId");
    await dedup().domains.cancelExport(domainId, str(form, "exportId"));
    revalidatePath(`/domains/${domainId}`);
    return { ok: true, message: "Export cancelled." };
  } catch (err) {
    return fail(err);
  }
}
