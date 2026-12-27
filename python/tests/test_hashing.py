"""Streamed sha256 (oid) hashing must match the shared vectors regardless of
chunk size."""

from __future__ import annotations

import io

from cav_hub.transfer import sha256_file, sha256_reader


def _content_for(vec: dict) -> bytes:
    if "repeat" in vec:
        return b"\x00" * vec["repeat"]
    return vec["content"].encode("utf-8")


def test_hash_vectors(hash_vectors):
    for vec in hash_vectors["vectors"]:
        data = _content_for(vec)
        got = sha256_reader(io.BytesIO(data))
        assert got == vec["oid"], f"{vec['name']}: {got} != {vec['oid']}"


def test_hash_independent_of_chunk_size(hash_vectors):
    # A 1 MiB input hashed with a tiny chunk size must equal the canonical oid.
    vec = next(v for v in hash_vectors["vectors"] if v["name"] == "one-mib-zeros")
    data = _content_for(vec)
    for chunk in (1, 7, 64, 999, 65536):
        assert sha256_reader(io.BytesIO(data), chunk_size=chunk) == vec["oid"]


def test_sha256_file(tmp_path, hash_vectors):
    vec = next(v for v in hash_vectors["vectors"] if v["name"] == "hello")
    p = tmp_path / "hello.txt"
    p.write_bytes(b"hello")
    assert sha256_file(p) == vec["oid"]


def test_empty_file(tmp_path, hash_vectors):
    empty = next(v for v in hash_vectors["vectors"] if v["name"] == "empty")
    p = tmp_path / "empty.bin"
    p.write_bytes(b"")
    assert sha256_file(p) == empty["oid"]
