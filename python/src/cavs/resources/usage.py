"""Usage / dedup-stats resource."""

from __future__ import annotations

from typing import Optional

from ..models import Usage, from_api
from ._base import Resource


class UsageResource(Resource):
    def get(self, *, org: Optional[str] = None) -> Usage:
        data = self._t.request_json("GET", f"/organizations/{self._org(org)}/usage")
        return from_api(Usage, data.get("usage", data))
