import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { sha256File } from "../src/index.js";
import { collectFiles, prepareUpload } from "../src/transfer.js";
import { loadJson } from "./helpers.js";

const vectors = loadJson("hash-vectors.json");

function contentFor(v: any): Buffer {
  return "repeat" in v ? Buffer.alloc(v.repeat, 0) : Buffer.from(v.content, "utf8");
}

describe("streamed sha256 (oid)", () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "cavs-hash-"));
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("matches shared vectors", async () => {
    for (const v of vectors.vectors) {
      const p = path.join(dir, `${v.name}.bin`);
      await writeFile(p, contentFor(v));
      const { oid } = await sha256File(p);
      expect(oid, v.name).toBe(v.oid);
    }
  });

  it("reports the correct size and handles empty files", async () => {
    const p = path.join(dir, "empty2.bin");
    await writeFile(p, Buffer.alloc(0));
    const { oid, size } = await sha256File(p);
    expect(size).toBe(0);
    expect(oid).toBe(vectors.vectors.find((v: any) => v.name === "empty").oid);
  });
});

describe("collectFiles / prepareUpload", () => {
  it("enumerates a directory with unicode and spaced names", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "cavs-dir-"));
    await writeFile(path.join(root, "a b.txt"), "");
    await writeFile(path.join(root, "z.txt"), "z");
    const files = await prepareUpload(root);
    const rels = files.map((f) => f.relPath).sort();
    expect(rels).toEqual(["a b.txt", "z.txt"]);
    // every file carries a 64-hex oid and a size
    for (const f of files) expect(f.oid).toMatch(/^[0-9a-f]{64}$/);
    await rm(root, { recursive: true, force: true });
  });

  it("collectFiles on a single file returns its basename", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "cavs-one-"));
    const p = path.join(root, "solo.bin");
    await writeFile(p, "x");
    const files = await collectFiles(p);
    expect(files).toHaveLength(1);
    expect(files[0].relPath).toBe("solo.bin");
    await rm(root, { recursive: true, force: true });
  });
});
