"""Service accounts resource (org admin, CONTRACT.md §4)."""

from __future__ import annotations

import builtins
from typing import Any, Optional

from ..models import ServiceAccount, from_api
from ._base import Resource


class ServiceAccountsResource(Resource):
    def list(self, *, org: Optional[str] = None) -> builtins.list[ServiceAccount]:
        data = self._t.request_json(
            "GET", f"/organizations/{self._org(org)}/service-accounts"
        )
        items = data.get("service_accounts") or data.get("data") or []
        return [from_api(ServiceAccount, item) for item in items]

    def create(self, name: str, *, org: Optional[str] = None, **body: Any) -> ServiceAccount:
        body["name"] = name
        data = self._t.request_json(
            "POST", f"/organizations/{self._org(org)}/service-accounts", json=body
        )
        return from_api(ServiceAccount, data.get("service_account", data))

    def update(self, sa_id: str, *, org: Optional[str] = None, **body: Any) -> ServiceAccount:
        data = self._t.request_json(
            "PATCH", f"/organizations/{self._org(org)}/service-accounts/{sa_id}", json=body
        )
        return from_api(ServiceAccount, data.get("service_account", data))

    def delete(self, sa_id: str, *, org: Optional[str] = None) -> None:
        self._t.request(
            "DELETE", f"/organizations/{self._org(org)}/service-accounts/{sa_id}"
        )

    def create_key(self, sa_id: str, *, org: Optional[str] = None) -> ServiceAccount:
        """Create a new key. The secret is returned once, on ``.key``."""
        data = self._t.request_json(
            "POST", f"/organizations/{self._org(org)}/service-accounts/{sa_id}/keys"
        )
        return from_api(ServiceAccount, data.get("service_account", data))

    def rotate_key(self, sa_id: str, key: str, *, org: Optional[str] = None) -> ServiceAccount:
        data = self._t.request_json(
            "POST",
            f"/organizations/{self._org(org)}/service-accounts/{sa_id}/keys/{key}/rotate",
        )
        return from_api(ServiceAccount, data.get("service_account", data))

    def delete_key(self, sa_id: str, key: str, *, org: Optional[str] = None) -> None:
        self._t.request(
            "DELETE",
            f"/organizations/{self._org(org)}/service-accounts/{sa_id}/keys/{key}",
        )
