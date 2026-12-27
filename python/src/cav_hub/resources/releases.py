"""Releases resource."""

from __future__ import annotations

import builtins
from typing import Optional

from ..models import Release, from_api
from ._base import Resource


class ReleasesResource(Resource):
    def list(self, project: str, *, org: Optional[str] = None) -> builtins.list[Release]:
        repo = self._repo(project, org)
        data = self._t.request_json("GET", f"/repositories/{repo}/releases")
        items = data.get("releases") or data.get("data") or []
        return [from_api(Release, item) for item in items]

    def get(self, project: str, tag: str, *, org: Optional[str] = None) -> Release:
        repo = self._repo(project, org)
        data = self._t.request_json("GET", f"/repositories/{repo}/releases/{tag}")
        return from_api(Release, data.get("release", data))
