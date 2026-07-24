import { createHash } from "node:crypto";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";

import { describe, expect, it } from "vitest";

import { CAVS, CAVSError, TemporaryServiceError, uri, InvalidURIError } from "../src/index.js";
import { redactToken } from "../src/auth.js";
import { MockRouter, makeClient } from "./helpers.js";

const REPO = "proj";
const oidOf = (d: Uint8Array) => createHash("sha256").update(d).digest("hex");

describe("artifacts discovery", () => {
  it("get / versions / list", async () => {
    const r = new MockRouter()
      .onJson("GET", "/api/v1/artifacts/a1", { id: "a1", name: "m", kind: "model" })
      .onJson("GET", "/api/v1/artifacts/a1/versions", [{ version: "1.0.0", sha256: "x" }])
      .onJson("GET", "/api/v1/organizations/acme/artifacts", [{ id: "a1", name: "m", kind: "model" }]);
    const client = makeClient(r.fetch);
    expect((await client.artifacts.get("a1")).id).toBe("a1");
    expect((await client.artifacts.versions("a1"))[0].version).toBe("1.0.0");
    expect((await client.artifacts.list({ type: "model", q: "m", limit: 5 }))[0].id).toBe("a1");
  });

  it("list without an org throws", async () => {
    const r = new MockRouter();
    const client = new CAVS({ token: "cavs_sk_x", api: "https://hub.test", fetch: r.fetch });
    await expect(client.artifacts.list()).rejects.toBeInstanceOf(CAVSError);
  });
});

describe("artifacts download error paths", () => {
  it("throws when resolve returns no repository", async () => {
    const r = new MockRouter().onJson("GET", "/api/v1/resolve", { files: [{ path: "a", oid: "x" }] });
    const client = makeClient(r.fetch);
    await expect(
      client.artifacts.download("cavs://acme/proj/model/m:1.0.0", { dest: "." }),
    ).rejects.toBeInstanceOf(CAVSError);
  });

  it("throws when there are no files", async () => {
    const r = new MockRouter().onJson("GET", "/api/v1/resolve", { repository: REPO, files: [] });
    const client = makeClient(r.fetch);
    await expect(
      client.artifacts.download("cavs://acme/proj/model/m:1.0.0", { dest: "." }),
    ).rejects.toBeInstanceOf(CAVSError);
  });

  it("throws when authorization fails", async () => {
    const r = new MockRouter()
      .onJson("GET", "/api/v1/resolve", { repository: REPO, files: [{ path: "a", oid: "x" }] })
      .onJson("POST", `/api/v1/repositories/${REPO}/downloads/authorize`, [
        { oid: "x", error: "denied" },
      ]);
    const client = makeClient(r.fetch);
    await expect(
      client.artifacts.download("cavs://acme/proj/model/m:1.0.0", { dest: "." }),
    ).rejects.toBeInstanceOf(CAVSError);
  });
});

describe("upload progress", () => {
  it("emits hash + upload progress events", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "cavs-prog-"));
    const p = path.join(dir, "m.bin");
    const data = Buffer.alloc(1024, 9);
    await writeFile(p, data);
    const oid = oidOf(data);
    const r = new MockRouter()
      .onJson("POST", `/api/v1/repositories/${REPO}/uploads`, { session_id: "s" })
      .onJson("POST", `/api/v1/repositories/${REPO}/uploads/s/objects`, [
        { oid, exists: false, upload_url: "https://storage.test/put/x" },
      ])
      .on("PUT", "presign", () => ({ status: 200 }))
      .onSuffix("POST", "/complete", () => ({ json: {} }))
      .onJson("POST", `/api/v1/repositories/${REPO}/uploads/s/finalize`, {
        artifact_id: "a1",
        version: "1",
        sha256: oid,
      });
    const client = makeClient(r.fetch);
    const phases = new Set<string>();
    await client.artifacts.upload({
      path: p,
      project: REPO,
      name: "m",
      kind: "model",
      version: "1",
      onProgress: (e) => phases.add(e.phase),
    });
    expect(phases.has("hash")).toBe(true);
    expect(phases.has("upload")).toBe(true);
    await rm(dir, { recursive: true, force: true });
  });
});

describe("misc coverage", () => {
  it("usage without an org throws", async () => {
    const client = new CAVS({ token: "cavs_sk_x", api: "https://hub.test", fetch: new MockRouter().fetch });
    await expect(client.usage.get()).rejects.toBeInstanceOf(CAVSError);
  });

  it("sends X-CAVS-Run-ID when configured", async () => {
    const r = new MockRouter().onJson("GET", "/api/v1/users/me", { id: "u" });
    const client = makeClient(r.fetch, { runId: "run-9" });
    await client.me();
    expect(r.calls[0].headers["x-cavs-run-id"]).toBe("run-9");
  });

  it("parses 204 and empty responses", async () => {
    const base = "/api/v1/organizations/acme/service-accounts";
    const r = new MockRouter()
      .on("DELETE", `${base}/sa9`, () => ({ status: 204 }))
      .on("DELETE", `${base}/sa9/keys/k9`, () => ({ status: 200 })); // empty body
    const client = makeClient(r.fetch);
    await expect(client.serviceAccounts.delete("sa9")).resolves.toBeUndefined();
    await expect(client.serviceAccounts.deleteKey("sa9", "k9")).resolves.toBeUndefined();
  });

  it("errors after exhausting redirects", async () => {
    const r = new MockRouter().on("GET", "/api/v1/loop", () => ({
      status: 302,
      headers: { location: "https://hub.test/api/v1/loop" },
    }));
    const client = makeClient(r.fetch);
    await expect(client.http.requestJson({ path: "/api/v1/loop" })).rejects.toBeInstanceOf(
      TemporaryServiceError,
    );
  });

  it("never breaks a request if onDeprecation throws", async () => {
    const r = new MockRouter().on("GET", "/api/v1/users/me", () => ({
      json: { id: "u" },
      headers: { "x-cavs-deprecation": "old" },
    }));
    const client = makeClient(r.fetch, {
      onDeprecation: () => {
        throw new Error("boom");
      },
    });
    expect((await client.me()).id).toBe("u");
  });

  it("redactToken handles unknown prefixes", () => {
    expect(redactToken("plaintokenABCD")).toBe("…ABCD");
    expect(redactToken("ab")).toBe("…ab");
  });

  it("uri edge cases", () => {
    expect(() => uri.parse(null as unknown as string)).toThrow(InvalidURIError);
    expect(() => uri.parse("x".repeat(60))).toThrow(InvalidURIError);
    expect(() =>
      uri.format({ org: "o", project: "p", kind: "k", name: "n", oid: "zz" }),
    ).toThrow(InvalidURIError);
  });
});
