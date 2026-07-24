import { createHash } from "node:crypto";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { UploadError } from "../src/index.js";
import { MockRouter, makeClient } from "./helpers.js";

const REPO = "proj";

function oidOf(data: Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

/** A router pre-wired for the full upload choreography. */
function uploadRouter(opts: { stored?: Set<string> } = {}): { router: MockRouter } {
  const stored = opts.stored ?? new Set<string>();
  const r = new MockRouter()
    .onJson("POST", `/api/v1/repositories/${REPO}/uploads`, { session_id: "s" })
    .on("POST", `/api/v1/repositories/${REPO}/uploads/s/objects`, (call) => {
      const body = JSON.parse(call.body ?? "{}");
      const objects = body.objects.map((o: any) =>
        stored.has(o.oid)
          ? { oid: o.oid, exists: true }
          : { oid: o.oid, exists: false, upload_url: `https://storage.test/put/${o.oid}` },
      );
      return { json: objects };
    })
    .onSuffix("PUT", "presign", () => ({ status: 200 }))
    .onSuffix("POST", "/complete", () => ({ json: {} }))
    .onJson("POST", `/api/v1/repositories/${REPO}/uploads/s/finalize`, {
      artifact_id: "a1",
      version: "1.4.0",
      sha256: "deadbeef",
      logical_bytes: 50,
      physical_bytes: 20,
      deduplicated_bytes: 30,
      deduplication_ratio: 0.6,
    });
  // Presigned PUT goes to the "presign" key, but onSuffix matches hub paths only.
  r.on("PUT", "presign", () => ({ status: 200 }));
  return { router: r };
}

describe("artifacts.upload", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "cavs-up-"));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("runs the full choreography and returns dedup stats", async () => {
    const p = path.join(dir, "model.bin");
    await writeFile(p, Buffer.alloc(50, 65));
    const { router } = uploadRouter();
    const client = makeClient(router.fetch);

    const res = await client.artifacts.upload({
      path: p,
      project: REPO,
      name: "resnet50",
      kind: "model",
      version: "1.4.0",
      metadata: { framework: "pytorch" },
    });

    expect(res.artifactId).toBe("a1");
    expect(res.deduplicationRatio).toBe(0.6);
    expect(res.reference).toBe("cavs://acme/proj/model/resnet50:1.4.0");
    expect(res.files[0].deduplicated).toBe(false);
    // exactly one presigned PUT happened
    expect(router.calls.filter((c) => c.method === "PUT" && c.path === "presign")).toHaveLength(1);
    // idempotency keys were sent on session + finalize
    const sess = router.calls.find((c) => c.path.endsWith("/uploads"));
    expect(sess?.headers["idempotency-key"]).toBeDefined();
  });

  it("skips the PUT for objects that already exist (dedup)", async () => {
    const p = path.join(dir, "model.bin");
    const data = Buffer.alloc(50, 66);
    await writeFile(p, data);
    const { router } = uploadRouter({ stored: new Set([oidOf(data)]) });
    const client = makeClient(router.fetch);

    const res = await client.artifacts.upload({
      path: p,
      project: REPO,
      name: "m",
      kind: "model",
      version: "1.0.0",
    });
    expect(res.files[0].deduplicated).toBe(true);
    expect(router.calls.filter((c) => c.method === "PUT")).toHaveLength(0);
  });

  it("fails fast when the path does not exist", async () => {
    const { router } = uploadRouter();
    const client = makeClient(router.fetch);
    await expect(
      client.artifacts.upload({
        path: path.join(dir, "nope"),
        project: REPO,
        name: "m",
        kind: "model",
        version: "1",
      }),
    ).rejects.toBeTruthy();
  });

  it("throws when the upload is cancelled", async () => {
    const p = path.join(dir, "m.bin");
    await writeFile(p, "data");
    const { router } = uploadRouter();
    const client = makeClient(router.fetch);
    const ac = new AbortController();
    ac.abort();
    await expect(
      client.artifacts.upload({
        path: p,
        project: REPO,
        name: "m",
        kind: "model",
        version: "1",
        signal: ac.signal,
      }),
    ).rejects.toBeTruthy();
  });

  it("errors when the server rejects an object authorization", async () => {
    const p = path.join(dir, "m.bin");
    const data = Buffer.from("x");
    await writeFile(p, data);
    const r = new MockRouter()
      .onJson("POST", `/api/v1/repositories/${REPO}/uploads`, { session_id: "s" })
      .on("POST", `/api/v1/repositories/${REPO}/uploads/s/objects`, () => ({
        json: [{ oid: oidOf(data), error: "denied" }],
      }));
    const client = makeClient(r.fetch);
    await expect(
      client.artifacts.upload({ path: p, project: REPO, name: "m", kind: "model", version: "1" }),
    ).rejects.toBeInstanceOf(UploadError);
  });
});

describe("artifacts.download", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "cavs-dl2-"));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("resolves a reference, authorizes, streams and verifies", async () => {
    const payload = Buffer.from("resolved-bytes");
    const oid = oidOf(payload);
    const ref = `cavs://acme/${REPO}/model/m:1.0.0`;
    const r = new MockRouter()
      .onJson("GET", "/api/v1/resolve", {
        repository: REPO,
        files: [{ path: "m.bin", oid, size: payload.length }],
      })
      .onJson("POST", `/api/v1/repositories/${REPO}/downloads/authorize`, [
        { oid, download_url: "https://storage.test/get/x" },
      ])
      .on("GET", "presign", () => ({ bytes: new Uint8Array(payload) }));
    const client = makeClient(r.fetch);

    const out = await client.artifacts.download(ref, { dest: dir });
    expect(out.files[0].oid).toBe(oid);
    expect(await readFile(path.join(dir, "m.bin"))).toEqual(payload);
  });
});
