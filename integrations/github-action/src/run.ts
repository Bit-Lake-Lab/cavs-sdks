/**
 * Core action logic, decoupled from `@actions/core` and `@bitlakelab/cavs-hub` so it can be
 * unit-tested with fakes. `index.ts` wires in the real implementations.
 */

/** The subset of `@actions/core` this action uses. */
export interface CoreLike {
  getInput(name: string, options?: { required?: boolean }): string;
  setOutput(name: string, value: string): void;
  setFailed(message: string): void;
  info(message: string): void;
}

/** The result shape returned by `client.artifacts.upload` (from `@bitlakelab/cavs-hub`). */
export interface UploadResultLike {
  artifactId?: string;
  reference?: string;
  version?: string;
  sha256?: string;
  logicalBytes?: number;
  physicalBytes?: number;
  deduplicatedBytes?: number;
  deduplicationRatio?: number;
}

/** The subset of the CAVS client this action uses. */
export interface UploaderLike {
  artifacts: {
    upload(opts: {
      path: string;
      project: string;
      name: string;
      kind: string;
      version: string;
    }): Promise<UploadResultLike>;
  };
}

export async function run(core: CoreLike, client: UploaderLike): Promise<void> {
  try {
    const path = core.getInput("path", { required: true });
    const project = core.getInput("project", { required: true });
    const name = core.getInput("name", { required: true });
    const kind = core.getInput("kind", { required: true });
    const version = core.getInput("version", { required: true });

    const res = await client.artifacts.upload({ path, project, name, kind, version });

    core.setOutput("artifact-id", res.artifactId ?? "");
    core.setOutput("artifact-reference", res.reference ?? "");
    core.setOutput("version", res.version ?? version);
    core.setOutput("sha256", res.sha256 ?? "");
    core.setOutput("logical-bytes", String(res.logicalBytes ?? 0));
    core.setOutput("physical-bytes", String(res.physicalBytes ?? 0));
    core.setOutput("deduplicated-bytes", String(res.deduplicatedBytes ?? 0));
    core.setOutput("deduplication-ratio", String(res.deduplicationRatio ?? 0));

    const savedPct =
      res.deduplicationRatio !== undefined ? ` (${Math.round(res.deduplicationRatio * 100)}% deduplicated)` : "";
    core.info(`Uploaded ${res.reference ?? name}@${res.version ?? version}${savedPct}`);
  } catch (err) {
    core.setFailed(err instanceof Error ? err.message : String(err));
  }
}
