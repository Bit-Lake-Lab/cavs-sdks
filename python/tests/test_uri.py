"""cavs:// parser/formatter must satisfy the shared vectors exactly."""

from __future__ import annotations

import pytest

from cav_hub.uri import ParsedURI, URIError, format_uri, parse


def test_valid_vectors(uri_vectors):
    for case in uri_vectors["valid"]:
        parsed = parse(case["uri"])
        want = case["parsed"]
        assert parsed.org == want["org"]
        assert parsed.project == want["project"]
        assert parsed.kind == want["kind"]
        assert parsed.name == want["name"]
        assert parsed.version == want["version"]
        assert parsed.oid == want["oid"]
        assert parsed.immutable == want["immutable"]
        # round-trips to the canonical form
        assert format_uri(parsed) == case["canonical"]
        assert str(parsed) == case["canonical"]
        assert parsed.format() == case["canonical"]


def test_invalid_vectors(uri_vectors):
    for case in uri_vectors["invalid"]:
        with pytest.raises(URIError):
            parse(case["uri"])


def test_parse_rejects_non_string():
    with pytest.raises(URIError):
        parse(None)  # type: ignore[arg-type]


def test_format_requires_version_or_oid():
    with pytest.raises(URIError):
        format_uri(ParsedURI(org="o", project="p", kind="model", name="m"))


def test_format_immutable_requires_oid():
    with pytest.raises(URIError):
        format_uri(
            ParsedURI(org="o", project="p", kind="model", name="m", immutable=True)
        )
