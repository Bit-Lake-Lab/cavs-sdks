import { describe, expect, it, vi } from "vitest";

import {
  AuthenticationError,
  AuthorizationError,
  CAVSError,
  ConflictError,
  NotFoundError,
  QuotaExceededError,
  RateLimitError,
  TemporaryServiceError,
} from "../src/index.js";
import { MockRouter, makeClient, TEST_TOKEN } from "./helpers.js";

describe("HttpClient transport", () => {
  it("sends auth + telemetry headers", async () => {
    const r = new MockRouter().onJson("GET", "/api/v1/users/me", { id: "u1" });
    const client = makeClient(r.fetch);
    await client.me();
    const h = r.calls[0].headers;
    expect(h["authorization"]).toBe(`Bearer ${TEST_TOKEN}`);
    expect(h["user-agent"]).toMatch(/^cavs-node\//);
    expect(h["x-cavs-client"]).toBe("javascript-sdk");
    expect(h["x-cavs-integration"]).toBe("javascript-sdk");
    expect(h["x-cavs-integration-version"]).toBeDefined();
  });

  it("passes an Idempotency-Key", async () => {
    const r = new MockRouter().onJson("POST", "/api/v1/repositories/p/snapshots", { id: "s1" });
    const client = makeClient(r.fetch);
    await client.snapshots.create("p", { idempotencyKey: "abc-1" });
    expect(r.calls[0].headers["idempotency-key"]).toBe("abc-1");
  });

  it("retries on 500 then succeeds", async () => {
    let n = 0;
    const r = new MockRouter().on("GET", "/api/v1/users/me", () => {
      n += 1;
      return n < 3 ? { status: 500, json: { error: { message: "boom" } } } : { json: { id: "u1" } };
    });
    const client = makeClient(r.fetch);
    const me = await client.me();
    expect(me.id).toBe("u1");
    expect(n).toBe(3);
  });

  it("honours Retry-After on 429", async () => {
    const slept: number[] = [];
    let n = 0;
    const r = new MockRouter().on("GET", "/api/v1/users/me", () => {
      n += 1;
      return n === 1 ? { status: 429, headers: { "retry-after": "7" }, json: {} } : { json: { id: "u1" } };
    });
    const client = makeClient(r.fetch, { sleepImpl: async (ms) => void slept.push(ms) });
    await client.me();
    expect(slept[0]).toBe(7000);
  });

  it("retries a network error then succeeds", async () => {
    let n = 0;
    const fetchImpl = (async () => {
      n += 1;
      if (n === 1) throw new TypeError("network down");
      return new Response(JSON.stringify({ id: "u1" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;
    const client = makeClient(fetchImpl);
    const me = await client.me();
    expect(me.id).toBe("u1");
    expect(n).toBe(2);
  });

  it("surfaces TemporaryServiceError when network errors are exhausted", async () => {
    const fetchImpl = (async () => {
      throw new TypeError("down");
    }) as typeof fetch;
    const client = makeClient(fetchImpl, { maxRetries: 1 });
    await expect(client.me()).rejects.toBeInstanceOf(TemporaryServiceError);
  });

  it("follows redirects up to the bound", async () => {
    const r = new MockRouter()
      .on("GET", "/api/v1/users/me", () => ({
        status: 302,
        headers: { location: "https://hub.test/api/v1/after" },
      }))
      .onJson("GET", "/api/v1/after", { id: "redirected" });
    const client = makeClient(r.fetch);
    const me = await client.me();
    expect(me.id).toBe("redirected");
  });

  it.each([
    [401, AuthenticationError],
    [403, AuthorizationError],
    [404, NotFoundError],
    [409, ConflictError],
    [402, QuotaExceededError],
    [413, QuotaExceededError],
    [429, RateLimitError],
    [400, CAVSError],
  ])("maps status %i to the right error", async (status, ExpectedError) => {
    const r = new MockRouter().on("GET", "/api/v1/users/me", () => ({
      status,
      json: { error: { code: "x", message: "nope" } },
    }));
    const client = makeClient(r.fetch, { maxRetries: 0 });
    await expect(client.me()).rejects.toBeInstanceOf(ExpectedError as any);
  });

  it("calls onDeprecation when the server sends the header", async () => {
    const onDeprecation = vi.fn();
    const r = new MockRouter().on("GET", "/api/v1/users/me", () => ({
      json: { id: "u1" },
      headers: { "x-cavs-deprecation": "please upgrade" },
    }));
    const client = makeClient(r.fetch, { onDeprecation });
    await client.me();
    expect(onDeprecation).toHaveBeenCalledWith("please upgrade");
  });

  it("never leaks the token in an error", async () => {
    const r = new MockRouter().on("GET", "/api/v1/users/me", () => ({
      status: 401,
      json: { error: { message: "bad token" } },
    }));
    const client = makeClient(r.fetch, { maxRetries: 0 });
    const err = await client.me().catch((e) => e);
    expect(String(err)).not.toContain("TESTSECRETMIDDLE");
  });
});
