"""Shared base for resource namespaces."""

from __future__ import annotations

from typing import TYPE_CHECKING, Optional

from .._http import Transport

if TYPE_CHECKING:
    from ..client import CAVS


class Resource:
    def __init__(self, client: CAVS) -> None:
        self._client = client

    @property
    def _t(self) -> Transport:
        return self._client._transport

    def _org(self, org: Optional[str]) -> str:
        return org or self._client.default_org()

    def _repo(self, project: str, org: Optional[str]) -> str:
        return self._client.resolve_repo(project, org=self._org(org))
