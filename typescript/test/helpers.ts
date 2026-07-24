/** Test helpers: an injectable mock `fetch`, a client factory, and loaders for
 * the shared cross-SDK vectors in spec/contract/. No real network is used. */

import { readFileSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

import { CAVS, type CAVSOptions } from "../src/index.js";
import type { FetchLike } from "../src/http.js";

const dir = path.dirname(fileURLToPath(import.meta.url));
const contractDir = path.resolve(dir, "..", "..", "spec", "contract");

export const TEST_TOKEN = "cavs_sk_TESTSECRETMIDDLE1234";

export function loadJson(name: string): any {
  return JSON.parse(readFileSync(path.join(contractDir, name), "utf8"));
}

export interface RecordedCall {
  method: string;
  url: string;
  path: string;
  headers: Record<string, string>;
  body?: string;
}

export interface MockResult {
  status?: number;
  json?: unknown;
  bytes?: Uint8Array;
  headers?: Record<string, string>;
}

type Responder = (call: RecordedCall) => MockResult | Promise<MockResult>;

function headersToObject(h: RequestInit["headers"] | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!h) return out;
  if (h instanceof Headers) {
    h.forEach((v, k) => (out[k.toLowerCase()] = v));
  } else if (Array.isArray(h)) {
    for (const [k, v] of h) out[k.toLowerCase()] = v;
  } else {
    for (const [k, v] of Object.entries(h)) out[k.toLowerCase()] = String(v);
  }
  return out;
}

async function drain(stream: any): Promise<void> {
  await new Promise<void>((resolve) => {
    stream.on("end", resolve);
    stream.on("close", resolve);
    stream.on("error", resolve);
    stream.resume();
  });
}

/** A tiny router with an injectable `fetch`. Hub calls are matched by pathname;
 * presigned object-storage calls (any other host) match the key `presign`. */
export class MockRouter {
  readonly calls: RecordedCall[] = [];
  private exact = new Map<string, Responder>();
  private suffix: Array<{ method: string; suffix: string; fn: Responder }> = [];

  on(method: string, path: string, fn: Responder): this {
    this.exact.set(`${method.toUpperCase()} ${path}`, fn);
    return this;
  }

  onSuffix(method: string, suffix: string, fn: Responder): this {
    this.suffix.push({ method: method.toUpperCase(), suffix, fn });
    return this;
  }

  onJson(method: string, path: string, json: unknown, status = 200): this {
    return this.on(method, path, () => ({ json, status }));
  }

  readonly fetch: FetchLike = (async (input: any, init: any = {}) => {
    const urlStr = typeof input === "string" ? input : String(input);
    // Honour cancellation like a real fetch would.
    if (init.signal?.aborted) {
      const reason = init.signal.reason;
      throw reason instanceof Error ? reason : new DOMException("Aborted", "AbortError");
    }
    const u = new URL(urlStr);
    const isHub = u.host === "hub.test";
    const key = isHub ? u.pathname : "presign";

    let body: string | undefined;
    const b: any = init.body;
    if (b && typeof b.pipe === "function") {
      await drain(b); // node Readable (streamed upload)
    } else if (typeof b === "string") {
      body = b;
    }

    const call: RecordedCall = {
      method: (init.method ?? "GET").toUpperCase(),
      url: urlStr,
      path: key,
      headers: headersToObject(init.headers),
      body,
    };
    this.calls.push(call);

    let fn = this.exact.get(`${call.method} ${key}`);
    if (!fn && isHub) {
      const m = this.suffix.find((s) => s.method === call.method && u.pathname.endsWith(s.suffix));
      fn = m?.fn;
    }
    if (!fn) {
      return new Response(JSON.stringify({ error: { message: `no route: ${call.method} ${key}` } }), {
        status: 599,
        headers: { "content-type": "application/json" },
      });
    }

    const r = await fn(call);
    const headers = { ...(r.headers ?? {}) };
    if (r.json !== undefined) {
      headers["content-type"] = "application/json";
      return new Response(JSON.stringify(r.json), { status: r.status ?? 200, headers });
    }
    if (r.bytes !== undefined) {
      return new Response(r.bytes, { status: r.status ?? 200, headers });
    }
    return new Response(null, { status: r.status ?? 200, headers });
  }) as FetchLike;
}

export function makeClient(fetchImpl: FetchLike, opts: Partial<CAVSOptions> = {}): CAVS {
  return new CAVS({
    token: TEST_TOKEN,
    api: "https://hub.test",
    org: "acme",
    fetch: fetchImpl,
    retryBaseMs: 0,
    sleepImpl: async () => {},
    ...opts,
  });
}
