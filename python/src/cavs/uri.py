"""``cavs://`` URI parsing and formatting (CONTRACT.md §9).

Behaviour is pinned by ``spec/contract/uri-vectors.json`` — shared by the Go
server and every SDK.

Forms::

    cavs://{org}/{project}/{kind}/{name}:{version}            logical (mutable)
    cavs://{org}/{project}/{kind}/{name}@sha256:{oid}         immutable
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Optional

from .exceptions import CAVSError

SCHEME = "cavs://"
_OID_RE = re.compile(r"^[0-9a-f]{64}$")
_SHA_MARKER = "@sha256:"


class URIError(CAVSError):
    """A ``cavs://`` string could not be parsed."""


@dataclass(frozen=True)
class ParsedURI:
    org: str
    project: str
    kind: str
    name: str
    version: Optional[str] = None
    oid: Optional[str] = None
    immutable: bool = False

    def format(self) -> str:
        return format_uri(self)

    def __str__(self) -> str:
        return format_uri(self)


def parse(uri: str) -> ParsedURI:
    """Parse a ``cavs://`` URI, raising :class:`URIError` if it is invalid."""
    if not isinstance(uri, str) or not uri.startswith(SCHEME):
        raise URIError(f"invalid cavs uri: wrong scheme: {uri!r}")

    rest = uri[len(SCHEME) :]
    segments = rest.split("/")
    if len(segments) != 4:
        raise URIError(f"invalid cavs uri: expected org/project/kind/name, got {uri!r}")

    org, project, kind, last = segments
    if not org or not project or not kind or not last:
        raise URIError(f"invalid cavs uri: empty path segment in {uri!r}")

    if _SHA_MARKER in last:
        name, _, oid = last.partition(_SHA_MARKER)
        if not name:
            raise URIError(f"invalid cavs uri: empty name in {uri!r}")
        if ":" in name:
            # e.g. name:version@sha256:oid — cannot carry both a version and an oid.
            raise URIError(f"invalid cavs uri: both version and oid in {uri!r}")
        if not _OID_RE.match(oid):
            raise URIError(f"invalid cavs uri: oid is not 64 lowercase hex chars in {uri!r}")
        return ParsedURI(
            org=org, project=project, kind=kind, name=name, version=None, oid=oid, immutable=True
        )

    if ":" in last:
        name, _, version = last.partition(":")
        if not name:
            raise URIError(f"invalid cavs uri: empty name in {uri!r}")
        if not version:
            raise URIError(f"invalid cavs uri: empty version in {uri!r}")
        return ParsedURI(
            org=org, project=project, kind=kind, name=name,
            version=version, oid=None, immutable=False,
        )

    raise URIError(f"invalid cavs uri: missing version and oid in {uri!r}")


def format_uri(parsed: ParsedURI) -> str:
    """Render a :class:`ParsedURI` back to its canonical string form."""
    if parsed.immutable or parsed.oid is not None:
        if not parsed.oid:
            raise URIError("cannot format immutable uri without an oid")
        return (
            f"{SCHEME}{parsed.org}/{parsed.project}/{parsed.kind}/"
            f"{parsed.name}@sha256:{parsed.oid}"
        )
    if not parsed.version:
        raise URIError("cannot format logical uri without a version")
    return f"{SCHEME}{parsed.org}/{parsed.project}/{parsed.kind}/{parsed.name}:{parsed.version}"
