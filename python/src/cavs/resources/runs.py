"""Runs resource (CONTRACT.md §4 runs & lineage)."""

from __future__ import annotations

import builtins
from typing import Any, Optional

from ..models import Run, from_api
from ._base import Resource


class RunsResource(Resource):
    def create(
        self,
        project: str,
        name: str,
        system: str,
        *,
        org: Optional[str] = None,
        metadata: Optional[dict[str, Any]] = None,
        idempotency_key: Optional[str] = None,
        **extra: Any,
    ) -> Run:
        repo = self._repo(project, org)
        body: dict[str, Any] = {"name": name, "system": system}
        if metadata:
            body["metadata"] = metadata
        body.update(extra)
        data = self._t.request_json(
            "POST", f"/repositories/{repo}/runs", json=body, idempotency_key=idempotency_key
        )
        return from_api(Run, data.get("run", data))

    def list(self, project: str, *, org: Optional[str] = None) -> builtins.list[Run]:
        repo = self._repo(project, org)
        data = self._t.request_json("GET", f"/repositories/{repo}/runs")
        items = data.get("runs") or data.get("data") or []
        return [from_api(Run, item) for item in items]

    def get(self, project: str, run: str, *, org: Optional[str] = None) -> Run:
        repo = self._repo(project, org)
        data = self._t.request_json("GET", f"/repositories/{repo}/runs/{run}")
        return from_api(Run, data.get("run", data))

    def update(
        self,
        project: str,
        run: str,
        *,
        org: Optional[str] = None,
        idempotency_key: Optional[str] = None,
        **fields: Any,
    ) -> Run:
        repo = self._repo(project, org)
        data = self._t.request_json(
            "PATCH",
            f"/repositories/{repo}/runs/{run}",
            json=fields,
            idempotency_key=idempotency_key,
        )
        return from_api(Run, data.get("run", data))

    def add_artifacts(
        self,
        project: str,
        run: str,
        artifacts: builtins.list[Any],
        *,
        org: Optional[str] = None,
        idempotency_key: Optional[str] = None,
    ) -> dict[str, Any]:
        repo = self._repo(project, org)
        return self._t.request_json(
            "POST",
            f"/repositories/{repo}/runs/{run}/artifacts",
            json={"artifacts": artifacts},
            idempotency_key=idempotency_key,
        )
