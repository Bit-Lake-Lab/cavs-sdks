"""Upload/download data-plane choreography, dedup/resume, checksum verify,
cancellation, progress, and path-traversal safety (CONTRACT §5)."""

from __future__ import annotations

import hashlib

import httpx
import pytest

from cav_hub.exceptions import ChecksumError, DownloadError, UploadError
from cav_hub.transfer import (
    _safe_relative,
    collect_files,
    download_object,
    prepare_upload_files,
    upload_files,
)
from conftest import Router, make_transport

REPO = "repo1"


def _oid(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _upload_router(*, stored: set[str] | None = None) -> tuple[Router, dict]:
    """Router that plays the full upload choreography. ``stored`` oids are
    reported as already-existing (dedup/resume)."""
    stored = stored or set()
    state: dict = {"put": [], "completed": [], "finalized": False}

    r = Router()
    r.add("POST", f"/api/v1/repositories/{REPO}/uploads", {"session_id": "sess1"})

    def authorize(req: httpx.Request) -> httpx.Response:
        import json

        body = json.loads(req.content)
        objs = []
        for o in body["objects"]:
            oid = o["oid"]
            if oid in stored:
                objs.append({"oid": oid, "exists": True})
            else:
                objs.append(
                    {"oid": oid, "exists": False,
                     "upload_url": f"https://storage.test/put/{oid}"}
                )
        return httpx.Response(200, json={"objects": objs})

    r.add_fn("POST", f"/api/v1/repositories/{REPO}/uploads/sess1/objects", authorize)

    def put(req: httpx.Request) -> httpx.Response:
        state["put"].append(req.url.path.rsplit("/", 1)[-1])
        return httpx.Response(200)

    r.add_fn("PUT", "presign", put)

    def complete(req: httpx.Request) -> httpx.Response:
        state["completed"].append(req.url.path.split("/objects/")[1].split("/")[0])
        return httpx.Response(200, json={})

    # complete has a dynamic oid segment; match by suffix.
    r.add_suffix("POST", "/complete", complete)

    def finalize(_req: httpx.Request) -> httpx.Response:
        state["finalized"] = True
        return httpx.Response(200, json={
            "artifact_id": "art1",
            "artifact_reference": "cavs://acme/proj/model/m:1.0.0",
            "version": "1.0.0",
            "sha256": "deadbeef",
            "logical_bytes": 100,
            "physical_bytes": 40,
            "deduplicated_bytes": 60,
            "deduplication_ratio": 0.6,
        })

    r.add_fn("POST", f"/api/v1/repositories/{REPO}/uploads/sess1/finalize", finalize)
    return r, state


def test_upload_full_flow(tmp_path):
    f = tmp_path / "a.bin"
    f.write_bytes(b"A" * 100)
    files = prepare_upload_files(f)
    r, state = _upload_router()
    t = make_transport(r)

    result = upload_files(
        t, REPO, files, descriptor={"name": "m", "kind": "model", "version": "1.0.0"},
        idempotency_key="idem-1",
    )
    assert result["artifact_id"] == "art1"
    assert state["finalized"]
    assert state["put"] == [files[0].oid]
    assert state["completed"] == [files[0].oid]


def test_upload_dedup_skips_stored_objects(tmp_path):
    f = tmp_path / "a.bin"
    f.write_bytes(b"A" * 100)
    files = prepare_upload_files(f)
    r, state = _upload_router(stored={files[0].oid})
    t = make_transport(r)

    upload_files(t, REPO, files, descriptor={"name": "m"}, idempotency_key="idem-1")
    assert state["put"] == []          # nothing uploaded
    assert state["completed"] == []    # nothing completed
    assert state["finalized"]


def test_upload_idempotency_key_sent_on_session_and_finalize(tmp_path):
    f = tmp_path / "a.bin"
    f.write_bytes(b"data")
    files = prepare_upload_files(f)
    seen_keys: list[tuple[str, str | None]] = []

    r = Router()

    def session(req: httpx.Request) -> httpx.Response:
        seen_keys.append(("uploads", req.headers.get("Idempotency-Key")))
        return httpx.Response(200, json={"session_id": "sess1"})

    def finalize(req: httpx.Request) -> httpx.Response:
        seen_keys.append(("finalize", req.headers.get("Idempotency-Key")))
        return httpx.Response(200, json={"artifact_id": "a"})

    r.add_fn("POST", f"/api/v1/repositories/{REPO}/uploads", session)
    # mark the object as already stored so no PUT/complete is needed
    r.add("POST", f"/api/v1/repositories/{REPO}/uploads/sess1/objects",
          {"objects": [{"oid": files[0].oid, "exists": True}]})
    r.add_fn("POST", f"/api/v1/repositories/{REPO}/uploads/sess1/finalize", finalize)

    t = make_transport(r)
    upload_files(t, REPO, files, descriptor={"name": "m"}, idempotency_key="K9")
    assert seen_keys == [("uploads", "K9"), ("finalize", "K9")]


def test_upload_empty_list_raises():
    t = make_transport(Router())
    with pytest.raises(UploadError):
        upload_files(t, REPO, [], descriptor={}, idempotency_key="k")


def test_upload_authorize_error(tmp_path):
    f = tmp_path / "a.bin"
    f.write_bytes(b"x")
    files = prepare_upload_files(f)
    r = Router()
    r.add("POST", f"/api/v1/repositories/{REPO}/uploads", {"session_id": "sess1"})
    r.add("POST", f"/api/v1/repositories/{REPO}/uploads/sess1/objects",
          {"objects": [{"oid": files[0].oid, "error": "denied"}]})
    t = make_transport(r)
    with pytest.raises(UploadError, match="authorize failed"):
        upload_files(t, REPO, files, descriptor={"name": "m"}, idempotency_key="k")


def test_upload_put_failure(tmp_path):
    f = tmp_path / "a.bin"
    f.write_bytes(b"x")
    files = prepare_upload_files(f)
    r = Router()
    r.add("POST", f"/api/v1/repositories/{REPO}/uploads", {"session_id": "sess1"})
    r.add("POST", f"/api/v1/repositories/{REPO}/uploads/sess1/objects",
          {"objects": [{"oid": files[0].oid, "exists": False,
                        "upload_url": "https://storage.test/put/x"}]})
    r.add_fn("PUT", "presign", lambda _req: httpx.Response(403))
    t = make_transport(r)
    with pytest.raises(UploadError):
        upload_files(t, REPO, files, descriptor={"name": "m"}, idempotency_key="k")


def test_upload_progress_and_cancel(tmp_path):
    f = tmp_path / "a.bin"
    f.write_bytes(b"A" * 100)
    files = prepare_upload_files(f)

    # progress callback
    r, _ = _upload_router()
    t = make_transport(r)
    seen: list[tuple[int, int]] = []
    upload_files(t, REPO, files, descriptor={"name": "m"}, idempotency_key="k",
                 on_progress=lambda done, total: seen.append((done, total)))
    assert seen and seen[-1][0] == 100

    # cancellation before the session opens
    class Cancel:
        def is_set(self):
            return True

    with pytest.raises(UploadError, match="cancelled"):
        upload_files(t, REPO, files, descriptor={"name": "m"}, idempotency_key="k",
                     cancel=Cancel())


def test_prepare_upload_files_missing_path(tmp_path):
    with pytest.raises(UploadError):
        prepare_upload_files(tmp_path / "nope")


# -- directories / unicode / spaces / empty ---------------------------------


def test_collect_files_directory_unicode_and_spaces(tmp_path):
    (tmp_path / "sub").mkdir()
    (tmp_path / "sub" / "nést wörld.txt").write_bytes(b"1")
    (tmp_path / "a b.txt").write_bytes(b"")  # empty file with a space
    (tmp_path / "z.txt").write_bytes(b"z")
    files = collect_files(tmp_path)
    arcnames = sorted(a for _, a in files)
    assert arcnames == ["a b.txt", "sub/nést wörld.txt", "z.txt"]


def test_safe_relative_rejects_traversal(tmp_path):
    with pytest.raises(UploadError):
        _safe_relative(tmp_path, "../escape")


def test_safe_relative_allows_nested(tmp_path):
    p = _safe_relative(tmp_path, "a/b/c.txt")
    assert str(p).startswith(str(tmp_path.resolve()))


# -- download ---------------------------------------------------------------


def test_download_verifies_checksum_and_atomic_rename(tmp_path):
    payload = b"hello world" * 10
    oid = _oid(payload)
    r = Router()
    r.add_fn("GET", "presign", lambda _req: httpx.Response(200, content=payload))
    t = make_transport(r)
    dest = tmp_path / "out.bin"
    got = download_object(t, oid, "https://storage.test/get/x", dest)
    assert got.read_bytes() == payload
    # no leftover temp files
    assert list(tmp_path.glob(".*part")) == []


def test_download_checksum_mismatch(tmp_path):
    r = Router()
    r.add_fn("GET", "presign", lambda _req: httpx.Response(200, content=b"tampered"))
    t = make_transport(r)
    wrong_oid = _oid(b"original")
    dest = tmp_path / "out.bin"
    with pytest.raises(ChecksumError):
        download_object(t, wrong_oid, "https://storage.test/get/x", dest)
    assert not dest.exists()
    assert list(tmp_path.iterdir()) == []  # temp cleaned up


def test_download_http_error(tmp_path):
    r = Router()
    r.add_fn("GET", "presign", lambda _req: httpx.Response(404))
    t = make_transport(r)
    with pytest.raises(DownloadError):
        download_object(t, _oid(b"x"), "https://storage.test/get/x", tmp_path / "o.bin")


def test_download_skips_existing_without_force(tmp_path):
    dest = tmp_path / "out.bin"
    dest.write_bytes(b"already here")
    r = Router()  # no GET route registered -> would 599 if it tried
    t = make_transport(r)
    got = download_object(t, _oid(b"x"), "https://storage.test/get/x", dest)
    assert got.read_bytes() == b"already here"


def test_download_cancel(tmp_path):
    class Cancel:
        def is_set(self):
            return True

    r = Router()
    r.add_fn("GET", "presign", lambda _req: httpx.Response(200, content=b"data"))
    t = make_transport(r)
    with pytest.raises(DownloadError, match="cancelled"):
        download_object(t, _oid(b"data"), "https://storage.test/get/x",
                        tmp_path / "o.bin", cancel=Cancel())
    assert list(tmp_path.iterdir()) == []
