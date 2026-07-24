/**
 * `cavs://` URI parsing and formatting (CONTRACT.md §9).
 *
 *   cavs://{org}/{project}/{kind}/{name}:{version}            logical (mutable)
 *   cavs://{org}/{project}/{kind}/{name}@sha256:{oid}         immutable
 *
 * Behaviour is pinned by spec/contract/uri-vectors.json — every valid vector
 * must parse to its `parsed` object and reformat to its `canonical` string, and
 * every invalid vector must throw.
 */

import { CAVSError } from "./errors.js";

const SCHEME = "cavs://";
const OID_RE = /^[0-9a-f]{64}$/;
const SHA_MARKER = "@sha256:";

/** A parsed `cavs://` URI. Exactly one of {@link version} / {@link oid} is set. */
export interface ParsedURI {
  org: string;
  project: string;
  kind: string;
  name: string;
  /** Logical version tag, or `null` for immutable references. */
  version: string | null;
  /** 64-char lowercase hex sha256, or `null` for logical references. */
  oid: string | null;
  /** `true` when the reference is pinned to an oid. */
  immutable: boolean;
}

/** Raised when a string is not a valid `cavs://` URI. */
export class InvalidURIError extends CAVSError {}

/**
 * Parse a `cavs://` URI into its components.
 *
 * @throws {InvalidURIError} when the URI is malformed.
 */
export function parse(uri: string): ParsedURI {
  if (typeof uri !== "string" || !uri.startsWith(SCHEME)) {
    throw new InvalidURIError(`Invalid cavs:// URI: wrong scheme (${redact(uri)})`);
  }

  const rest = uri.slice(SCHEME.length);
  const segments = rest.split("/");
  if (segments.length !== 4) {
    throw new InvalidURIError(
      `Invalid cavs:// URI: expected org/project/kind/name, got ${segments.length} segment(s)`,
    );
  }

  const [org, project, kind, last] = segments;
  if (!org || !project || !kind || !last) {
    throw new InvalidURIError("Invalid cavs:// URI: empty path segment");
  }

  const shaIdx = last.indexOf(SHA_MARKER);
  if (shaIdx !== -1) {
    const name = last.slice(0, shaIdx);
    const oid = last.slice(shaIdx + SHA_MARKER.length);
    if (!name) {
      throw new InvalidURIError("Invalid cavs:// URI: empty name");
    }
    if (name.includes(":")) {
      throw new InvalidURIError("Invalid cavs:// URI: cannot specify both version and oid");
    }
    if (!OID_RE.test(oid)) {
      throw new InvalidURIError("Invalid cavs:// URI: oid must be 64 lowercase hex chars");
    }
    return { org, project, kind, name, version: null, oid, immutable: true };
  }

  const colonIdx = last.indexOf(":");
  if (colonIdx === -1) {
    throw new InvalidURIError("Invalid cavs:// URI: missing version or @sha256:oid");
  }
  const name = last.slice(0, colonIdx);
  const version = last.slice(colonIdx + 1);
  if (!name) {
    throw new InvalidURIError("Invalid cavs:// URI: empty name");
  }
  if (!version) {
    throw new InvalidURIError("Invalid cavs:// URI: empty version");
  }
  return { org, project, kind, name, version, oid: null, immutable: false };
}

/** Format a {@link ParsedURI} (or the equivalent fields) back to a canonical string. */
export function format(parsed: {
  org: string;
  project: string;
  kind: string;
  name: string;
  version?: string | null;
  oid?: string | null;
}): string {
  const { org, project, kind, name, version, oid } = parsed;
  if (!org || !project || !kind || !name) {
    throw new InvalidURIError("Cannot format cavs:// URI: missing required field");
  }
  if (oid) {
    if (version) {
      throw new InvalidURIError("Cannot format cavs:// URI: both version and oid provided");
    }
    if (!OID_RE.test(oid)) {
      throw new InvalidURIError("Cannot format cavs:// URI: oid must be 64 lowercase hex chars");
    }
    return `${SCHEME}${org}/${project}/${kind}/${name}${SHA_MARKER}${oid}`;
  }
  if (!version) {
    throw new InvalidURIError("Cannot format cavs:// URI: either version or oid is required");
  }
  return `${SCHEME}${org}/${project}/${kind}/${name}:${version}`;
}

function redact(uri: string): string {
  if (typeof uri !== "string") {
    return String(uri);
  }
  return uri.length > 40 ? `${uri.slice(0, 40)}…` : uri;
}
