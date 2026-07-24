"""Snapshots resource."""

from __future__ import annotations

import builtins
from typing import Any, Optional

from ..models import Snapshot, from_api
from ._base import Resource


class SnapshotsResource(Resource):
    def list(self, project: str, *, org: Optional[str] = None) -> builtins.list[Snapshot]:
        repo = self._repo(project, org)
        data = self._t.request_json("GET", f"/repositories/{repo}/snapshots")
        items = data.get("snapshots") or data.get("data") or []
        return [from_api(Snapshot, item) for item in items]

    def create(
        self,
        project: str,
        *,
        org: Optional[str] = None,
        idempotency_key: Optional[str] = None,
        **body: Any,
    ) -> Snapshot:
        repo = self._repo(project, org)
        data = self._t.request_json(
            "POST",
            f"/repositories/{repo}/snapshots",
            json=body,
            idempotency_key=idempotency_key,
        )
        return from_api(Snapshot, data.get("snapshot", data))
