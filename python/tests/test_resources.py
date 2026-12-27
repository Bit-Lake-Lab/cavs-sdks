"""End-to-end resource behaviour through the CAVS client (mocked Hub)."""

from __future__ import annotations

import hashlib

import httpx
import pytest

from cav_hub.exceptions import DownloadError
from conftest import Router, make_client

PROJECT = "proj"


def _oid(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


# -- artifacts.upload --------------------------------------------------------


def test_artifacts_upload_returns_dedup_stats(tmp_path):
    f = tmp_path / "model.bin"
    f.write_bytes(b"M" * 50)
    oid = _oid(b"M" * 50)

    r = Router()
    r.add("POST", f"/api/v1/repositories/{PROJECT}/uploads", {"session_id": "s"})
    r.add("POST", f"/api/v1/repositories/{PROJECT}/uploads/s/objects",
          {"objects": [{"oid": oid, "exists": False, "upload_url": "https://st.test/p"}]})
    r.add_fn("PUT", "presign", lambda _req: httpx.Response(200))
    r.add("POST", f"/api/v1/repositories/{PROJECT}/uploads/s/objects/{oid}/complete", {})
    r.add("POST", f"/api/v1/repositories/{PROJECT}/uploads/s/finalize", {
        "artifact_id": "a1", "version": "1.4.0", "sha256": oid,
        "logical_bytes": 50, "physical_bytes": 20,
        "deduplicated_bytes": 30, "deduplication_ratio": 0.6,
    })
    client = make_client(r)
    res = client.artifacts.upload(f, PROJECT, "resnet50", "model", "1.4.0",
                                  metadata={"framework": "pytorch"}, labels=["prod"])
    assert res.artifact_id == "a1"
    assert res.deduplication_ratio == 0.6
    # reference synthesised from the descriptor when the server omits it
    assert res.reference == "cavs://acme/proj/model/resnet50:1.4.0"


# -- artifacts.download ------------------------------------------------------


def test_download_by_oid_requires_project(tmp_path):
    r = Router()
    client = make_client(r)
    with pytest.raises(DownloadError, match="requires project"):
        client.artifacts.download(_oid(b"x"), tmp_path / "o", project=None)


def test_download_by_oid(tmp_path):
    payload = b"weights"
    oid = _oid(payload)
    r = Router()
    r.add("POST", f"/api/v1/repositories/{PROJECT}/downloads/authorize",
          {"objects": [{"oid": oid, "download_url": "https://st.test/g"}]})
    r.add_fn("GET", "presign", lambda _req: httpx.Response(200, content=payload))
    client = make_client(r)
    out = client.artifacts.download(oid, tmp_path / "w.bin", project=PROJECT)
    assert out[0].read_bytes() == payload


def test_download_by_immutable_reference(tmp_path):
    payload = b"immutable-bytes"
    oid = _oid(payload)
    ref = f"cavs://acme/{PROJECT}/model/m@sha256:{oid}"
    r = Router()
    r.add("POST", f"/api/v1/repositories/{PROJECT}/downloads/authorize",
          {"objects": [{"oid": oid, "download_url": "https://st.test/g"}]})
    r.add_fn("GET", "presign", lambda _req: httpx.Response(200, content=payload))
    client = make_client(r)
    out = client.artifacts.download(ref, tmp_path)  # dest is a dir
    assert out[0].read_bytes() == payload


def test_download_by_logical_reference_resolves(tmp_path):
    payload = b"resolved"
    oid = _oid(payload)
    ref = f"cavs://acme/{PROJECT}/model/m:1.0.0"
    r = Router()
    r.add("GET", "/api/v1/resolve", {"objects": [{"oid": oid, "path": "m.bin"}]})
    r.add("POST", f"/api/v1/repositories/{PROJECT}/downloads/authorize",
          {"objects": [{"oid": oid, "download_url": "https://st.test/g"}]})
    r.add_fn("GET", "presign", lambda _req: httpx.Response(200, content=payload))
    client = make_client(r)
    out = client.artifacts.download(ref, tmp_path)
    assert out[0].read_bytes() == payload


def test_download_authorize_error(tmp_path):
    oid = _oid(b"x")
    r = Router()
    r.add("POST", f"/api/v1/repositories/{PROJECT}/downloads/authorize",
          {"objects": [{"oid": oid, "error": "forbidden"}]})
    client = make_client(r)
    with pytest.raises(DownloadError, match="authorize failed"):
        client.artifacts.download(oid, tmp_path / "o", project=PROJECT)


# -- artifacts.list/get/versions --------------------------------------------


def test_artifacts_list_get_versions():
    r = Router()
    r.add("GET", "/api/v1/organizations/acme/artifacts",
          {"artifacts": [{"artifact_id": "a1", "name": "m", "kind": "model"}]})
    r.add("GET", "/api/v1/artifacts/a1", {"artifact": {"artifact_id": "a1", "name": "m"}})
    r.add("GET", "/api/v1/artifacts/a1/versions",
          {"versions": [{"artifact_id": "a1", "version": "1.0.0"}]})
    client = make_client(r)
    assert client.artifacts.list(type="model", q="res", limit=10)[0].artifact_id == "a1"
    assert client.artifacts.get("a1").name == "m"
    assert client.artifacts.versions("a1")[0].version == "1.0.0"


# -- runs / snapshots / releases / lineage / usage / service accounts --------


def test_runs_lifecycle():
    r = Router()
    r.add("POST", f"/api/v1/repositories/{PROJECT}/runs",
          {"run": {"id": "r1", "system": "mlflow", "status": "running"}})
    r.add("GET", f"/api/v1/repositories/{PROJECT}/runs",
          {"runs": [{"id": "r1"}]})
    r.add("GET", f"/api/v1/repositories/{PROJECT}/runs/r1", {"run": {"id": "r1"}})
    r.add("PATCH", f"/api/v1/repositories/{PROJECT}/runs/r1",
          {"run": {"id": "r1", "status": "completed"}})
    r.add("POST", f"/api/v1/repositories/{PROJECT}/runs/r1/artifacts", {"ok": True})
    client = make_client(r)
    assert client.runs.create(PROJECT, "train", "mlflow", metadata={"epochs": 5}).id == "r1"
    assert client.runs.list(PROJECT)[0].id == "r1"
    assert client.runs.get(PROJECT, "r1").id == "r1"
    assert client.runs.update(PROJECT, "r1", status="completed").status == "completed"
    assert client.runs.add_artifacts(PROJECT, "r1", [{"oid": "x", "role": "output"}])["ok"]


def test_snapshots_and_releases():
    r = Router()
    r.add("GET", f"/api/v1/repositories/{PROJECT}/snapshots", {"snapshots": [{"id": "s1"}]})
    r.add("POST", f"/api/v1/repositories/{PROJECT}/snapshots", {"snapshot": {"id": "s2"}})
    r.add("GET", f"/api/v1/repositories/{PROJECT}/releases", {"releases": [{"tag": "v1"}]})
    r.add("GET", f"/api/v1/repositories/{PROJECT}/releases/v1", {"release": {"tag": "v1"}})
    client = make_client(r)
    assert client.snapshots.list(PROJECT)[0].id == "s1"
    assert client.snapshots.create(PROJECT, kind="manual").id == "s2"
    assert client.releases.list(PROJECT)[0].tag == "v1"
    assert client.releases.get(PROJECT, "v1").tag == "v1"


def test_lineage_and_usage():
    r = Router()
    r.add("GET", f"/api/v1/repositories/{PROJECT}/graph", {"nodes": [], "edges": []})
    r.add("POST", f"/api/v1/repositories/{PROJECT}/graph/edges", {"ok": True})
    r.add("GET", "/api/v1/organizations/acme/usage",
          {"usage": {"logical_bytes": 100, "physical_bytes": 40}})
    client = make_client(r)
    assert "edges" in client.lineage.graph(PROJECT)
    assert client.lineage.add_edge(PROJECT, from_type="run", to_type="artifact",
                                   relation="produced")["ok"]
    assert client.usage.get().physical_bytes == 40


def test_service_accounts():
    r = Router()
    r.add("GET", "/api/v1/organizations/acme/service-accounts",
          {"service_accounts": [{"id": "sa1", "name": "ci"}]})
    r.add("POST", "/api/v1/organizations/acme/service-accounts",
          {"service_account": {"id": "sa2", "name": "prod"}})
    r.add("PATCH", "/api/v1/organizations/acme/service-accounts/sa2",
          {"service_account": {"id": "sa2", "disabled": True}})
    r.add("DELETE", "/api/v1/organizations/acme/service-accounts/sa2", {})
    r.add("POST", "/api/v1/organizations/acme/service-accounts/sa2/keys",
          {"service_account": {"id": "sa2", "key": "cavs_sk_new"}})
    r.add("POST", "/api/v1/organizations/acme/service-accounts/sa2/keys/k1/rotate",
          {"service_account": {"id": "sa2", "key": "cavs_sk_rot"}})
    r.add("DELETE", "/api/v1/organizations/acme/service-accounts/sa2/keys/k1", {})
    client = make_client(r)
    assert client.service_accounts.list()[0].id == "sa1"
    assert client.service_accounts.create("prod").id == "sa2"
    assert client.service_accounts.update("sa2", disabled=True).disabled is True
    client.service_accounts.delete("sa2")
    assert client.service_accounts.create_key("sa2").key == "cavs_sk_new"
    assert client.service_accounts.rotate_key("sa2", "k1").key == "cavs_sk_rot"
    client.service_accounts.delete_key("sa2", "k1")
