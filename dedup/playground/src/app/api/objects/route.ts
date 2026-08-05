import { NextResponse } from "next/server";

import { dedup, describeError } from "@/lib/dedup";

/**
 * Object upload.
 *
 * This is a route handler rather than a server action because an action would buffer
 * the whole file before the SDK ever saw it, which defeats the point: the body here
 * is piped straight from the browser into the chunker, so nothing is ever held whole
 * in this process.
 */

export const runtime = "nodejs";
// The body is a live stream; there is nothing here to cache.
export const dynamic = "force-dynamic";

export async function POST(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const namespaceId = url.searchParams.get("namespaceId");
  const key = url.searchParams.get("key");

  if (!namespaceId || !key) {
    return NextResponse.json(
      { error: "namespaceId and key are both required." },
      { status: 400 },
    );
  }
  if (!req.body) {
    return NextResponse.json({ error: "The request had no body." }, { status: 400 });
  }

  // Passed through so the server can check the plan's object-size limit and monthly
  // allowance BEFORE ingesting. Without it those checks cannot run, and an upload
  // that should have been refused up front fails partway instead.
  const declared = req.headers.get("content-length");
  const size = declared ? Number(declared) : undefined;

  try {
    const result = await dedup().objects.put({
      namespaceId,
      key,
      body: req.body,
      size: Number.isFinite(size) ? size : undefined,
      contentType: req.headers.get("content-type") ?? "application/octet-stream",
      // Sent as X-Cavs-Meta-* so the round trip through object metadata is visible too.
      metadata: { uploadedvia: "playground" },
      timeoutMs: 10 * 60_000,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    const described = describeError(err);
    // Reuse the server's own status when it gave one — a 402 over the plan limit and
    // a 409 concurrent-write conflict mean different things to the caller.
    const status =
      typeof (err as { status?: number }).status === "number"
        ? (err as { status: number }).status
        : 500;
    return NextResponse.json(described, { status });
  }
}
