"""Artifacts resource: upload, download, list, get, versions."""

from __future__ import annotations

import builtins
import os
import re
from pathlib import Path
from typing import Any, Optional

from ..exceptions import DownloadError
from ..models import Artifact, ArtifactVersion, UploadResult, from_api
from ..transfer import (
    ProgressCallback,
    _safe_relative,
    download_object,
    prepare_upload_files,
    upload_files,
)
from ..uri import ParsedURI, format_uri, parse
from ._base import Resource

_OID_RE = re.compile(r"^[0-9a-f]{64}$")


class ArtifactsResource(Resource):
    def upload(
        self,
        path: os.PathLike[str] | str,
        project: str,
        name: str,
        kind: str,
        version: str,
        *,
        org: Optional[str] = None,
        metadata: Optional[dict[str, Any]] = None,
        labels: Optional[builtins.list[str]] = None,
        on_progress: Optional[ProgressCallback] = None,
        idempotency_key: Optional[str] = None,
        cancel: Optional[Any] = None,
    ) -> UploadResult:
        the_org = self._org(org)
        repo = self._repo(project, the_org)

        files = prepare_upload_files(path)

        descriptor: dict[str, Any] = {"name": name, "kind": kind, "version": version}
        if metadata:
            descriptor["metadata"] = metadata
        if labels:
            descriptor["labels"] = labels

        idem = idempotency_key or f"upload:{the_org}/{project}/{kind}/{name}:{version}"

        finalize = upload_files(
            self._t,
            repo,
            files,
            descriptor=descriptor,
            idempotency_key=idem,
            on_progress=on_progress,
            cancel=cancel,
        )

        reference = finalize.get("artifact_reference") or finalize.get("reference")
        if not reference:
            reference = format_uri(
                ParsedURI(org=the_org, project=project, kind=kind, name=name, version=version)
            )

        return UploadResult(
            artifact_id=finalize.get("artifact_id"),
            reference=reference,
            version=finalize.get("version", version),
            sha256=finalize.get("sha256"),
            logical_bytes=finalize.get("logical_bytes"),
            physical_bytes=finalize.get("physical_bytes"),
            deduplicated_bytes=finalize.get("deduplicated_bytes"),
            deduplication_ratio=finalize.get("deduplication_ratio"),
            raw=finalize,
        )

    def download(
        self,
        reference_or_oid: str,
        dest: os.PathLike[str] | str,
        *,
        project: Optional[str] = None,
        org: Optional[str] = None,
        force: bool = False,
        on_progress: Optional[ProgressCallback] = None,
        cancel: Optional[Any] = None,
    ) -> builtins.list[Path]:
        the_org, the_project, name, targets = self._resolve_targets(
            reference_or_oid, project=project, org=org
        )
        repo = self._repo(the_project, the_org)

        oids = [oid for oid, _ in targets]
        auth = self._t.request_json(
            "POST",
            f"/repositories/{repo}/downloads/authorize",
            json={"oids": oids},
        )
        items = auth.get("objects") or auth.get("downloads") or []
        url_by_oid: dict[str, str] = {}
        for item in items:
            if item.get("error"):
                raise DownloadError(
                    f"authorize failed for {item.get('oid')}: {item['error']}",
                    code="authorize_failed",
                )
            if item.get("download_url"):
                url_by_oid[item["oid"]] = item["download_url"]

        dest_path = Path(dest)
        multi = any(rel is not None for _, rel in targets)
        written: list[Path] = []

        for oid, rel in targets:
            url = url_by_oid.get(oid)
            if not url:
                raise DownloadError(f"no download_url returned for {oid}")
            if multi:
                target = _safe_relative(dest_path, rel or oid)
            elif dest_path.is_dir():
                target = dest_path / (name or oid)
            else:
                target = dest_path
            written.append(
                download_object(
                    self._t,
                    oid,
                    url,
                    target,
                    on_progress=on_progress,
                    cancel=cancel,
                    force=force,
                )
            )
        return written

    def list(
        self,
        *,
        org: Optional[str] = None,
        type: Optional[str] = None,
        q: Optional[str] = None,
        limit: Optional[int] = None,
    ) -> builtins.list[Artifact]:
        params: dict[str, Any] = {}
        if type:
            params["type"] = type
        if q:
            params["q"] = q
        if limit:
            params["limit"] = limit
        data = self._t.request_json(
            "GET", f"/organizations/{self._org(org)}/artifacts", params=params or None
        )
        items = data.get("artifacts") or data.get("data") or []
        return [from_api(Artifact, item) for item in items]

    def get(self, artifact_id: str) -> Artifact:
        data = self._t.request_json("GET", f"/artifacts/{artifact_id}")
        return from_api(Artifact, data.get("artifact", data))

    def versions(self, artifact_id: str) -> builtins.list[ArtifactVersion]:
        data = self._t.request_json("GET", f"/artifacts/{artifact_id}/versions")
        items = data.get("versions") or data.get("data") or []
        return [from_api(ArtifactVersion, item) for item in items]

    # -- helpers -----------------------------------------------------------

    def _resolve_targets(
        self, reference_or_oid: str, *, project: Optional[str], org: Optional[str]
    ) -> tuple[str, str, Optional[str], builtins.list[tuple[str, Optional[str]]]]:
        """Return ``(org, project, name, [(oid, relpath|None), ...])``."""
        if _OID_RE.match(reference_or_oid):
            if not project:
                raise DownloadError("downloading by bare oid requires project=")
            return self._org(org), project, None, [(reference_or_oid, None)]

        parsed = parse(reference_or_oid)
        the_org = org or parsed.org
        the_project = project or parsed.project

        if parsed.immutable and parsed.oid:
            return the_org, the_project, parsed.name, [(parsed.oid, None)]

        # logical reference -> resolve to its objects
        resolved = self._t.request_json("GET", "/resolve", params={"uri": reference_or_oid})
        objects = resolved.get("objects")
        if isinstance(objects, list) and objects:
            targets = [(o["oid"], o.get("path")) for o in objects]
            return the_org, the_project, parsed.name, targets
        oid = resolved.get("oid")
        if oid:
            return the_org, the_project, parsed.name, [(oid, None)]
        raise DownloadError(f"could not resolve {reference_or_oid!r} to any object")
