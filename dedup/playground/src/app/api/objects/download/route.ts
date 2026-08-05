import { NextResponse } from "next/server";

import { dedup, describeError } from "@/lib/dedup";

/**
 * Object download.
 *
 * The SDK resolves as soon as the restore's headers are in and hands over the body
 * still streaming, so this forwards that stream rather than buffering it. The read
 * amplification the engine reported is forwarded too: it is the honest cost of the
 * restore, and dropping it here is how a fragmented chunker profile stays invisible
 * until the storage bill arrives.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const namespaceId = url.searchParams.get("namespaceId");
  const key = url.searchParams.get("key");
  const versionId = url.searchParams.get("versionId") ?? undefined;

  if (!namespaceId || !key) {
    return NextResponse.json(
      { error: "namespaceId and key are both required." },
      { status: 400 },
    );
  }

  try {
    const object = await dedup().objects.get({
      namespaceId,
      key,
      versionId,
      timeoutMs: 10 * 60_000,
    });

    const filename = key.split("/").pop() || "download";
    const headers = new Headers({
      "Content-Type": object.contentType ?? "application/octet-stream",
      "Content-Length": String(object.size),
      "Content-Disposition": `attachment; filename="${encodeURIComponent(filename)}"`,
      "Cache-Control": "no-store",
    });
    if (object.versionId) headers.set("X-Cavs-Version-Id", object.versionId);
    if (object.manifestId) headers.set("X-Cavs-Manifest-Id", object.manifestId);
    if (object.packsTouched !== undefined) {
      headers.set("X-Cavs-Packs-Touched", String(object.packsTouched));
    }
    if (object.readAmplification !== undefined) {
      headers.set("X-Cavs-Read-Amplification", String(object.readAmplification));
    }

    return new Response(object.body, { status: 200, headers });
  } catch (err) {
    const described = describeError(err);
    const status =
      typeof (err as { status?: number }).status === "number"
        ? (err as { status: number }).status
        : 500;
    return NextResponse.json(described, { status });
  }
}
