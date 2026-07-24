import { describe, expect, it } from "vitest";

import { MockRouter, makeClient } from "./helpers.js";

const REPO = "proj";

describe("runs", () => {
  it("supports the full lifecycle", async () => {
    const r = new MockRouter()
      .on("POST", `/api/v1/repositories/${REPO}/runs`, (c) => {
        const b = JSON.parse(c.body ?? "{}");
        return { json: { id: "r1", status: "running", name: b.name } };
      })
      .onJson("GET", `/api/v1/repositories/${REPO}/runs`, [{ id: "r1" }])
      .onJson("GET", `/api/v1/repositories/${REPO}/runs/r1`, { id: "r1", status: "running" })
      .onJson("PATCH", `/api/v1/repositories/${REPO}/runs/r1`, { id: "r1", status: "completed" })
      .onJson("POST", `/api/v1/repositories/${REPO}/runs/r1/artifacts`, { ok: true });
    const client = makeClient(r.fetch);

    const run = await client.runs.create(REPO, { name: "train", system: "mlflow", metadata: { epochs: 5 } });
    expect(run.id).toBe("r1");
    expect((await client.runs.list(REPO))[0].id).toBe("r1");
    expect((await client.runs.get(REPO, "r1")).id).toBe("r1");
    expect((await client.runs.update(REPO, "r1", { status: "completed" })).status).toBe("completed");
    await client.runs.addArtifacts(REPO, "r1", [{ oid: "x", role: "output" }]);
    // create sent system in the body
    const create = r.calls.find((c) => c.method === "POST" && c.path.endsWith("/runs"));
    expect(JSON.parse(create!.body!).system).toBe("mlflow");
  });
});

describe("snapshots + releases", () => {
  it("lists and creates", async () => {
    const r = new MockRouter()
      .onJson("GET", `/api/v1/repositories/${REPO}/snapshots`, [{ id: "s1" }])
      .onJson("POST", `/api/v1/repositories/${REPO}/snapshots`, { id: "s2" })
      .onJson("GET", `/api/v1/repositories/${REPO}/releases`, [{ tag: "v1" }])
      .onJson("GET", `/api/v1/repositories/${REPO}/releases/v1`, { tag: "v1" });
    const client = makeClient(r.fetch);
    expect((await client.snapshots.list(REPO))[0].id).toBe("s1");
    expect((await client.snapshots.create(REPO, { message: "m" })).id).toBe("s2");
    expect((await client.releases.list(REPO))[0].tag).toBe("v1");
    expect((await client.releases.get(REPO, "v1")).tag).toBe("v1");
  });
});

describe("lineage + usage", () => {
  it("reads the graph, adds an edge, reads usage", async () => {
    const r = new MockRouter()
      .onJson("GET", `/api/v1/repositories/${REPO}/graph`, { nodes: [], edges: [] })
      .onJson("POST", `/api/v1/repositories/${REPO}/graph/edges`, { id: "e1", from: "run", to: "art" })
      .onJson("GET", "/api/v1/organizations/acme/usage", { logicalBytes: 100, physicalBytes: 40 });
    const client = makeClient(r.fetch);
    expect((await client.lineage.graph(REPO)).edges).toEqual([]);
    const edge = await client.lineage.addEdge(REPO, {
      fromType: "run",
      fromKey: "r1",
      toType: "artifact",
      toKey: "a1",
      relation: "produced",
    });
    expect(edge.id).toBe("e1");
    expect((await client.usage.get()).physicalBytes).toBe(40);
  });
});

describe("service accounts", () => {
  it("covers CRUD and key rotation", async () => {
    const base = "/api/v1/organizations/acme/service-accounts";
    const r = new MockRouter()
      .onJson("GET", base, [{ id: "sa1", name: "ci" }])
      .onJson("POST", base, { id: "sa2", name: "prod" })
      .onJson("PATCH", `${base}/sa2`, { id: "sa2", disabled: true })
      .onJson("DELETE", `${base}/sa2`, {})
      .onJson("POST", `${base}/sa2/keys`, { id: "k1", secret: "cavs_sk_new" })
      .onJson("POST", `${base}/sa2/keys/k1/rotate`, { id: "k2", secret: "cavs_sk_rot" })
      .onJson("DELETE", `${base}/sa2/keys/k1`, {});
    const client = makeClient(r.fetch);
    expect((await client.serviceAccounts.list())[0].id).toBe("sa1");
    expect((await client.serviceAccounts.create({ name: "prod" })).id).toBe("sa2");
    expect((await client.serviceAccounts.update("sa2", { disabled: true })).disabled).toBe(true);
    await client.serviceAccounts.delete("sa2");
    expect((await client.serviceAccounts.createKey("sa2")).secret).toBe("cavs_sk_new");
    expect((await client.serviceAccounts.rotateKey("sa2", "k1")).secret).toBe("cavs_sk_rot");
    await client.serviceAccounts.deleteKey("sa2", "k1");
  });
});
