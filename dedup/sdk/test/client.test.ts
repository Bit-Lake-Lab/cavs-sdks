import { describe, expect, it } from "vitest";

import { makeClient } from "./helpers.js";
import { CAVSDedup } from "../src/client.js";
import {
  AuthenticationError,
  AuthorizationError,
  ConflictError,
  DedupError,
  PlanLimitError,
  RateLimitError,
  TemporaryServiceError,
  toDedupError,
} from "../src/errors.js";

describe("construction", () => {
  it("refuses to build without a token", () => {
    expect(() => new CAVSDedup({ token: "" })).toThrow(DedupError);
  });

  it("requireOrg falls back to the client's organization", () => {
    const { client } = makeClient([]);
    expect(client.requireOrg()).toBe("org-1");
    expect(client.requireOrg("org-2")).toBe("org-2");
  });

  it("requireOrg explains itself when no organization is known", () => {
    const client = new CAVSDedup({ token: "t" });
    expect(() => client.requireOrg()).toThrow(/No organization specified/);
  });

  it("mounts the dedup API under /api/v1/dedup by default", async () => {
    const { client, calls } = makeClient([{ json: { plans: [] } }]);
    await client.catalog.plans();
    expect(new URL(calls[0].url).pathname).toBe("/api/v1/dedup/plans");
  });

  it("honours a custom base path", async () => {
    const recorded: string[] = [];
    const custom = new CAVSDedup({
      token: "t",
      baseUrl: "https://hub.example.com",
      basePath: "/v1",
      fetch: (async (input: unknown) => {
        recorded.push(String(input));
        return new Response(JSON.stringify({ plans: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }) as typeof fetch,
    });
    await custom.catalog.plans();
    expect(new URL(recorded[0]).pathname).toBe("/v1/plans");
  });
});

describe("error mapping", () => {
  const cases: Array<[number, unknown]> = [
    [401, AuthenticationError],
    [403, AuthorizationError],
    [409, ConflictError],
    [402, PlanLimitError],
    [429, RateLimitError],
    [500, TemporaryServiceError],
  ];

  for (const [status, ctor] of cases) {
    it(`maps ${status} to ${(ctor as { name: string }).name}`, () => {
      const err = toDedupError(status, { error: { code: "c", message: "m" } });
      expect(err).toBeInstanceOf(ctor as never);
      expect(err.message).toBe("m");
      expect(err.status).toBe(status);
    });
  }

  it("keeps the server's details, which carry the plan limit", () => {
    const err = toDedupError(402, {
      error: { code: "payment_required", message: "over", details: { limit: 100, size: 200 } },
    });
    expect(err.details).toEqual({ limit: 100, size: 200 });
  });

  it("prefers the request id from the body over the header", () => {
    const err = toDedupError(500, { error: { message: "m", request_id: "body-id" } }, {
      requestId: "header-id",
    });
    expect(err.requestId).toBe("body-id");
  });

  it("falls back to a generic message when the envelope is missing", () => {
    const err = toDedupError(418, undefined);
    expect(err.message).toMatch(/status 418/);
  });
});

describe("retries", () => {
  it("retries a 429 and honours Retry-After", async () => {
    const { client, calls } = makeClient([
      { status: 429, headers: { "retry-after": "0" }, json: { error: { message: "slow down" } } },
      { status: 200, json: { plans: [] } },
    ]);
    await client.catalog.plans();
    expect(calls).toHaveLength(2);
  });

  it("retries a network error, then gives up as a temporary failure", async () => {
    const { client, calls } = makeClient([{ networkError: true }]);
    await expect(client.catalog.plans()).rejects.toBeInstanceOf(TemporaryServiceError);
    // Initial attempt plus the four default retries.
    expect(calls).toHaveLength(5);
  });

  it("does not retry a 404", async () => {
    const { client, calls } = makeClient([
      { status: 404, json: { error: { message: "nope" } } },
    ]);
    await expect(client.domains.get("d-1")).rejects.toThrow("nope");
    expect(calls).toHaveLength(1);
  });

  it("propagates a caller's cancellation untouched", async () => {
    const controller = new AbortController();
    controller.abort(new Error("user cancelled"));
    const { client } = makeClient([{ status: 200, json: { plans: [] } }]);
    await expect(client.catalog.plans(controller.signal)).rejects.toThrow("user cancelled");
  });
});

describe("domains", () => {
  it("requires an export before deleting, unless forced", async () => {
    const { client, calls } = makeClient([{ status: 200, json: { status: "deleting" } }]);
    await client.domains.delete("d-1", { force: true });
    expect(new URL(calls[0].url).searchParams.get("force")).toBe("true");
  });

  it("omits force when it was not asked for", async () => {
    const { client, calls } = makeClient([{ status: 200, json: { status: "deleting" } }]);
    await client.domains.delete("d-1");
    expect(new URL(calls[0].url).searchParams.get("force")).toBeNull();
  });

  it("surfaces the 409 that says there is no verified copy", async () => {
    const { client } = makeClient([
      {
        status: 409,
        json: {
          error: {
            code: "export_required",
            message: "this domain has no complete, verified export",
            details: { force: "?force=true" },
          },
        },
      },
    ]);
    const err = await client.domains.delete("d-1").catch((e) => e);
    expect(err).toBeInstanceOf(ConflictError);
    expect(err.code).toBe("export_required");
  });

  it("defaults a GC run to a dry run", async () => {
    const { client, calls } = makeClient([{ status: 202, json: { id: "gc-1" } }]);
    await client.domains.startGC("d-1");
    expect(JSON.parse(calls[0].body as string)).toEqual({ dry_run: true, compact: false });
  });

  it("sends a destructive run only when asked", async () => {
    const { client, calls } = makeClient([{ status: 202, json: { id: "gc-1" } }]);
    await client.domains.startGC("d-1", { dryRun: false, compact: true });
    expect(JSON.parse(calls[0].body as string)).toEqual({ dry_run: false, compact: true });
  });

  it("unwraps list envelopes", async () => {
    const { client } = makeClient([{ json: { packs: [{ id: "p-1" }] } }]);
    await expect(client.domains.listPacks("d-1")).resolves.toHaveLength(1);
  });

  it("returns an empty list when the envelope is empty", async () => {
    const { client } = makeClient([{ json: {} }]);
    await expect(client.domains.listIndexes("d-1")).resolves.toEqual([]);
  });
});

describe("batchCheck", () => {
  it("posts to the domain, since dedup is scoped there", async () => {
    const { client, calls } = makeClient([
      {
        json: {
          generation: 4,
          results: [{ ordinal: 0, state: "present" }],
          proof_required: false,
        },
      },
    ]);

    const res = await client.batchCheck("d-1", [{ hash: "aa".repeat(32), length: 100 }]);
    expect(new URL(calls[0].url).pathname).toBe("/api/v1/dedup/domains/d-1/chunks:batch-check");
    expect(res.results[0].state).toBe("present");
    expect(JSON.parse(calls[0].body as string).chunks[0].length).toBe(100);
  });
});
