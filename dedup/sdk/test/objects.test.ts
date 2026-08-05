import { describe, expect, it } from "vitest";

import { makeClient } from "./helpers.js";
import { NotFoundError } from "../src/errors.js";

const PUT_RESULT = {
  key: "models/resnet50.bin",
  version_id: "v-1",
  manifest_id: "m-1",
  etag: "\"abc\"",
  logical_bytes: 1000,
  unique_bytes: 400,
  stored_bytes: 300,
  deduped_bytes: 600,
  chunks: 10,
  unique_chunks: 4,
  packs_sealed: 0,
  duration_ms: 12,
};

describe("objects.put", () => {
  it("sends the key as a query parameter and returns the ingest arithmetic", async () => {
    const { client, calls } = makeClient([{ status: 201, json: PUT_RESULT }]);

    const res = await client.objects.put({
      namespaceId: "ns-1",
      key: "models/resnet50.bin",
      body: "hello world",
      contentType: "application/octet-stream",
    });

    expect(res.deduped_bytes).toBe(600);
    expect(res.unique_chunks).toBe(4);

    const call = calls[0];
    expect(call.method).toBe("POST");
    const url = new URL(call.url);
    expect(url.pathname).toBe("/api/v1/dedup/namespaces/ns-1/objects");
    // The key goes in the query, not the path, so slashes need no special handling.
    expect(url.searchParams.get("key")).toBe("models/resnet50.bin");
    expect(call.headers.Authorization).toBe("Bearer cavs_sk_test");
  });

  it("derives Content-Length from a string body", async () => {
    const { client, calls } = makeClient([{ status: 201, json: PUT_RESULT }]);
    await client.objects.put({ namespaceId: "ns-1", key: "a.txt", body: "12345" });
    expect(calls[0].headers["Content-Length"]).toBe("5");
  });

  it("sends metadata as X-Cavs-Meta-* headers", async () => {
    const { client, calls } = makeClient([{ status: 201, json: PUT_RESULT }]);
    await client.objects.put({
      namespaceId: "ns-1",
      key: "a.txt",
      body: "x",
      metadata: { framework: "pytorch" },
    });
    expect(calls[0].headers["X-Cavs-Meta-framework"]).toBe("pytorch");
  });

  it("does not retry a stream body, because it cannot be replayed", async () => {
    const { client, calls } = makeClient([{ status: 503, json: { error: { message: "busy" } } }]);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("data"));
        controller.close();
      },
    });

    await expect(
      client.objects.put({ namespaceId: "ns-1", key: "a.bin", body: stream, size: 4 }),
    ).rejects.toThrow();
    // One attempt only: a retry would resend an already-drained stream.
    expect(calls).toHaveLength(1);
  });

  it("retries a replayable body on 503", async () => {
    const { client, calls } = makeClient([
      { status: 503, json: { error: { message: "busy" } } },
      { status: 201, json: PUT_RESULT },
    ]);
    const res = await client.objects.put({ namespaceId: "ns-1", key: "a.txt", body: "x" });
    expect(res.key).toBe("models/resnet50.bin");
    expect(calls).toHaveLength(2);
  });
});

describe("objects.get", () => {
  it("encodes path segments without destroying the key's slashes", async () => {
    const { client, calls } = makeClient([{ status: 200, text: "payload" }]);
    await client.objects.get({ namespaceId: "ns-1", key: "a/b c/d.txt" });

    const url = new URL(calls[0].url);
    // Slashes survive as separators; the space inside a segment is encoded.
    expect(url.pathname).toBe("/api/v1/dedup/namespaces/ns-1/objects/a/b%20c/d.txt");
  });

  it("surfaces the restore cost headers", async () => {
    const { client } = makeClient([
      {
        status: 200,
        text: "payload",
        headers: {
          "content-length": "7",
          etag: "\"e1\"",
          "x-cavs-version-id": "v-9",
          "x-cavs-manifest-id": "m-9",
          "x-cavs-packs-touched": "3",
          "x-cavs-read-amplification": "2.500",
        },
      },
    ]);

    const res = await client.objects.get({ namespaceId: "ns-1", key: "a.txt" });
    expect(res.packsTouched).toBe(3);
    expect(res.readAmplification).toBe(2.5);
    expect(res.versionId).toBe("v-9");
    expect(res.partial).toBe(false);
    expect(await res.text()).toBe("payload");
  });

  it("sends a Range header and reports the object's full size", async () => {
    const { client, calls } = makeClient([
      {
        status: 206,
        text: "pay",
        headers: { "content-length": "3", "content-range": "bytes 0-2/7" },
      },
    ]);

    const res = await client.objects.get({
      namespaceId: "ns-1",
      key: "a.txt",
      range: { start: 0, end: 2 },
    });

    expect(calls[0].headers.Range).toBe("bytes=0-2");
    expect(res.partial).toBe(true);
    expect(res.size).toBe(3);
    expect(res.totalSize).toBe(7);
  });

  it("passes version_id through", async () => {
    const { client, calls } = makeClient([{ status: 200, text: "old" }]);
    await client.objects.get({ namespaceId: "ns-1", key: "a.txt", versionId: "v-3" });
    expect(new URL(calls[0].url).searchParams.get("version_id")).toBe("v-3");
  });
});

describe("objects.head and exists", () => {
  it("reads metadata from headers", async () => {
    const { client, calls } = makeClient([
      {
        status: 200,
        headers: {
          "content-length": "42",
          etag: "\"e2\"",
          "content-type": "text/plain",
          "last-modified": "Wed, 21 Oct 2026 07:28:00 GMT",
        },
      },
    ]);

    const res = await client.objects.head({ namespaceId: "ns-1", key: "a.txt" });
    expect(calls[0].method).toBe("HEAD");
    expect(res.size).toBe(42);
    expect(res.contentType).toBe("text/plain");
  });

  it("turns a 404 into false rather than throwing", async () => {
    const { client } = makeClient([{ status: 404 }]);
    await expect(client.objects.exists({ namespaceId: "ns-1", key: "gone" })).resolves.toBe(false);
  });

  it("lets a non-404 failure through", async () => {
    const { client } = makeClient([{ status: 403, json: { error: { message: "nope" } } }]);
    await expect(client.objects.exists({ namespaceId: "ns-1", key: "a" })).rejects.toThrow("nope");
  });
});

describe("objects.delete", () => {
  it("deletes the whole key when no version is given", async () => {
    const { client, calls } = makeClient([
      { status: 200, json: { key: "a.txt", versions_deleted: 2 } },
    ]);
    const res = await client.objects.delete({ namespaceId: "ns-1", key: "a.txt" });
    expect(calls[0].method).toBe("DELETE");
    expect(new URL(calls[0].url).searchParams.get("version_id")).toBeNull();
    expect(res.versions_deleted).toBe(2);
  });

  it("deletes one version when asked", async () => {
    const { client, calls } = makeClient([
      { status: 200, json: { key: "a.txt", version_id: "v-2", deleted: true } },
    ]);
    const res = await client.objects.delete({
      namespaceId: "ns-1",
      key: "a.txt",
      versionId: "v-2",
    });
    expect(new URL(calls[0].url).searchParams.get("version_id")).toBe("v-2");
    expect(res.deleted).toBe(true);
  });

  it("reports a delete marker on a versioned namespace", async () => {
    const { client } = makeClient([
      { status: 200, json: { key: "a.txt", delete_marker: true, version_id: "v-3" } },
    ]);
    const res = await client.objects.delete({ namespaceId: "ns-1", key: "a.txt" });
    expect(res.delete_marker).toBe(true);
  });

  it("raises NotFoundError for a missing key", async () => {
    const { client } = makeClient([
      { status: 404, json: { error: { code: "not_found", message: "object not found" } } },
    ]);
    await expect(
      client.objects.delete({ namespaceId: "ns-1", key: "ghost" }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("objects.list", () => {
  it("passes prefix and delimiter and returns common prefixes", async () => {
    const { client, calls } = makeClient([
      {
        status: 200,
        json: {
          objects: [],
          common_prefixes: ["models/"],
          truncated: false,
          next_start_after: "",
        },
      },
    ]);

    const res = await client.objects.list({
      namespaceId: "ns-1",
      prefix: "models/",
      delimiter: "/",
    });

    const url = new URL(calls[0].url);
    expect(url.searchParams.get("prefix")).toBe("models/");
    expect(url.searchParams.get("delimiter")).toBe("/");
    expect(res.common_prefixes).toEqual(["models/"]);
  });
});
