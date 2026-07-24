import { describe, expect, it } from "vitest";

import { uri, InvalidURIError } from "../src/index.js";
import { loadJson } from "./helpers.js";

const vectors = loadJson("uri-vectors.json");

describe("cavs:// uri", () => {
  it("parses every valid vector and reformats to canonical", () => {
    for (const c of vectors.valid) {
      const parsed = uri.parse(c.uri);
      expect(parsed).toMatchObject(c.parsed);
      expect(uri.format(parsed)).toBe(c.canonical);
    }
  });

  it("rejects every invalid vector", () => {
    for (const c of vectors.invalid) {
      expect(() => uri.parse(c.uri), c.uri).toThrow(InvalidURIError);
    }
  });

  it("format requires a version or an oid", () => {
    expect(() =>
      uri.format({ org: "o", project: "p", kind: "model", name: "m" }),
    ).toThrow(InvalidURIError);
  });

  it("format rejects both version and oid", () => {
    expect(() =>
      uri.format({
        org: "o",
        project: "p",
        kind: "model",
        name: "m",
        version: "1",
        oid: "a".repeat(64),
      }),
    ).toThrow(InvalidURIError);
  });
});
