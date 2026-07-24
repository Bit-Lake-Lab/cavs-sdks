import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { CAVS, CAVSError } from "../src/index.js";
import { resolveToken, redactToken } from "../src/auth.js";
import { AuthenticationError } from "../src/index.js";
import { MockRouter, makeClient } from "./helpers.js";

describe("CAVS client", () => {
  const savedEnv = { ...process.env };
  beforeEach(() => {
    delete process.env.CAVS_TOKEN;
    delete process.env.CAVS_API;
    delete process.env.CAVS_ORG;
  });
  afterEach(() => {
    process.env = { ...savedEnv };
  });

  it("fromEnv throws without a token", () => {
    expect(() => CAVS.fromEnv()).toThrow(AuthenticationError);
  });

  it("fromEnv reads CAVS_TOKEN / CAVS_API", () => {
    process.env.CAVS_TOKEN = "cavs_sk_env1234";
    process.env.CAVS_API = "https://hub.test";
    const client = CAVS.fromEnv();
    expect(client).toBeInstanceOf(CAVS);
  });

  it("resolveOrg throws when no org is available", () => {
    const client = new CAVS({ token: "cavs_sk_x", api: "https://hub.test" });
    expect(() => client.resolveOrg()).toThrow(CAVSError);
  });

  it("me(), search() and listRepositories() hit the right paths", async () => {
    const r = new MockRouter()
      .onJson("GET", "/api/v1/users/me", { id: "u1" })
      .onJson("GET", "/api/v1/search", { results: [] })
      .onJson("GET", "/api/v1/organizations/acme/repositories", { repositories: [] });
    const client = makeClient(r.fetch);
    expect((await client.me()).id).toBe("u1");
    await client.search("q");
    await client.listRepositories();
    expect(r.calls.map((c) => c.path)).toContain("/api/v1/search");
  });

  it("resolve() validates the reference before calling the server", async () => {
    const r = new MockRouter().onJson("GET", "/api/v1/resolve", { repository: "p" });
    const client = makeClient(r.fetch);
    await expect(client.resolve("not-a-cavs-uri")).rejects.toBeTruthy();
    await client.resolve("cavs://acme/p/model/m:1.0.0");
    expect(r.calls.some((c) => c.path === "/api/v1/resolve")).toBe(true);
  });
});

describe("auth helpers", () => {
  it("resolveToken precedence", () => {
    expect(resolveToken("cavs_sk_explicit", { CAVS_TOKEN: "cavs_sk_env" } as NodeJS.ProcessEnv)).toBe(
      "cavs_sk_explicit",
    );
    expect(resolveToken(undefined, { CAVS_TOKEN: "cavs_sk_env" } as NodeJS.ProcessEnv)).toBe(
      "cavs_sk_env",
    );
    expect(() => resolveToken(undefined, {} as NodeJS.ProcessEnv)).toThrow(AuthenticationError);
  });

  it("redactToken never exposes the secret body", () => {
    expect(redactToken("cavs_sk_SECRETMIDDLE1234")).toBe("cavs_sk_…1234");
    expect(redactToken(undefined)).toBe("…");
    expect(redactToken("cavs_pat_ABCDEFGH9999")).toBe("cavs_pat_…9999");
    expect(redactToken("cavs_sk_SECRETMIDDLE1234")).not.toContain("SECRETMIDDLE");
  });
});
