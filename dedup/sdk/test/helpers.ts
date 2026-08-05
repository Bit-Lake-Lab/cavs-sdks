import { CAVSDedup } from "../src/client.js";
import type { FetchLike } from "../src/http.js";

export interface RecordedCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: unknown;
}

export interface MockResponse {
  status?: number;
  json?: unknown;
  text?: string;
  headers?: Record<string, string>;
  /** Throw instead of responding, to exercise the network-error path. */
  networkError?: boolean;
}

/**
 * A fetch stub that records what it was asked and replays a queued script.
 *
 * The last queued response repeats once the script runs out, so a test only has to
 * enumerate the responses it actually cares about.
 */
export function mockFetch(script: MockResponse[]): {
  fetch: FetchLike;
  calls: RecordedCall[];
} {
  const calls: RecordedCall[] = [];
  let index = 0;

  const fetchImpl = (async (input: unknown, init?: RequestInit) => {
    const url = typeof input === "string" ? input : String(input);
    calls.push({
      url,
      method: init?.method ?? "GET",
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: init?.body,
    });

    const spec = script[Math.min(index, script.length - 1)] ?? {};
    index++;

    // A real fetch rejects on an aborted signal. A double that answered anyway would
    // let a broken cancellation path pass its own test.
    if (init?.signal?.aborted) {
      throw init.signal.reason instanceof Error
        ? init.signal.reason
        : new DOMException("The operation was aborted.", "AbortError");
    }

    if (spec.networkError) {
      throw new TypeError("fetch failed");
    }

    const status = spec.status ?? 200;
    const headers = new Headers(spec.headers ?? {});
    let body: string | null = null;
    if (spec.json !== undefined) {
      body = JSON.stringify(spec.json);
      if (!headers.has("content-type")) headers.set("content-type", "application/json");
    } else if (spec.text !== undefined) {
      body = spec.text;
    }
    // 204 and HEAD must not carry a body.
    return new Response(status === 204 ? null : body, { status, headers });
  }) as FetchLike;

  return { fetch: fetchImpl, calls };
}

export function makeClient(script: MockResponse[]): {
  client: CAVSDedup;
  calls: RecordedCall[];
} {
  const { fetch, calls } = mockFetch(script);
  const client = new CAVSDedup({
    token: "cavs_sk_test",
    baseUrl: "https://hub.example.com",
    organizationId: "org-1",
    fetch,
    // No real waiting in tests.
    retryBaseMs: 0,
    sleepImpl: async () => {},
  });
  return { client, calls };
}
