"""Lineage graph resource (CONTRACT.md §4)."""

from __future__ import annotations

from typing import Any, Optional

from ._base import Resource


class LineageResource(Resource):
    def graph(self, project: str, *, org: Optional[str] = None) -> dict[str, Any]:
        repo = self._repo(project, org)
        return self._t.request_json("GET", f"/repositories/{repo}/graph")

    def add_edge(
        self,
        project: str,
        *,
        org: Optional[str] = None,
        idempotency_key: Optional[str] = None,
        **edge: Any,
    ) -> dict[str, Any]:
        repo = self._repo(project, org)
        return self._t.request_json(
            "POST",
            f"/repositories/{repo}/graph/edges",
            json=edge,
            idempotency_key=idempotency_key,
        )
