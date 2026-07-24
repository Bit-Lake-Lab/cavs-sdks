import { createHash } from "node:crypto";
import { readdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ChecksumError, DownloadError } from "../src/index.js";
import { downloadToFile, safeJoin } from "../src/transfer.js";

function oidOf(data: Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}
function streamOf(data: Uint8Array): ReadableStream<Uint8Array> {
  return new Response(data).body as ReadableStream<Uint8Array>;
}

describe("downloadToFile", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "cavs-dl-"));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("verifies checksum, renames atomically, leaves no temp", async () => {
    const data = Buffer.from("hello world".repeat(100));
    const res = await downloadToFile(streamOf(data), {
      destDir: dir,
      relPath: "out/model.bin",
      oid: oidOf(data),
    });
    expect(res.size).toBe(data.length);
    expect(await readFile(path.join(dir, "out/model.bin"))).toEqual(data);
    // no *.part temp file left behind
    const leftover = await readdir(path.join(dir, "out"));
    expect(leftover).toEqual(["model.bin"]);
  });

  it("throws ChecksumError on mismatch and removes the temp", async () => {
    const data = Buffer.from("tampered");
    await expect(
      downloadToFile(streamOf(data), {
        destDir: dir,
        relPath: "x.bin",
        oid: oidOf(Buffer.from("original")),
      }),
    ).rejects.toBeInstanceOf(ChecksumError);
    expect(await readdir(dir)).toEqual([]);
  });

  it("reports progress", async () => {
    const data = Buffer.alloc(4096, 7);
    const events: number[] = [];
    await downloadToFile(streamOf(data), {
      destDir: dir,
      relPath: "p.bin",
      oid: oidOf(data),
      size: data.length,
      onProgress: (e) => events.push(e.loaded),
    });
    expect(events.at(-1)).toBe(data.length);
  });
});

describe("safeJoin path-traversal guard", () => {
  it("allows nested paths", () => {
    const p = safeJoin("/base", "a/b/c.txt");
    expect(p.startsWith(path.resolve("/base"))).toBe(true);
  });
  it("rejects ../ traversal", () => {
    expect(() => safeJoin("/base", "../escape")).toThrow(DownloadError);
  });
  it("rejects absolute members", () => {
    expect(() => safeJoin("/base", "/etc/passwd")).toThrow(DownloadError);
  });
});
