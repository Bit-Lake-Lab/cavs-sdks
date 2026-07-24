"""The :class:`CAVS` client — the SDK entry point."""

from __future__ import annotations

import os
from typing import Any, Optional

from ._http import DEFAULT_API, RetryConfig, Transport, build_verify
from .auth import redact_token, resolve_token
from .exceptions import AuthenticationError, CAVSError
from .models import Me, Repo, from_api
from .resources import (
    ArtifactsResource,
    LineageResource,
    ReleasesResource,
    RunsResource,
    ServiceAccountsResource,
    SnapshotsResource,
    UsageResource,
)

ENV_API = "CAVS_API"
ENV_ORG = "CAVS_ORG"
ENV_CA_BUNDLE = "CAVS_CA_BUNDLE"


class CAVS:
    """Client for the CAVS Hub canonical API.

    ``project`` is an alias for a repository. It is resolved within an org by
    matching against each repository's ``id``, ``slug`` or ``name``; if no
    listed repository matches, the value is used verbatim as a repository id.
    The org comes from (in order) an explicit argument, ``CAVS_ORG``, or the
    caller's default org from ``GET /users/me``.
    """

    def __init__(
        self,
        *,
        token: Optional[str] = None,
        api: Optional[str] = None,
        org: Optional[str] = None,
        timeout: float = 30.0,
        integration: str = "python-sdk",
        integration_version: Optional[str] = None,
        run_id: Optional[str] = None,
        ca_bundle: Optional[str] = None,
        verify: Any = None,
        retry: Optional[RetryConfig] = None,
        transport: Optional[Transport] = None,
    ) -> None:
        resolved_token = resolve_token(token)
        resolved_api = api or os.environ.get(ENV_API) or DEFAULT_API
        resolved_org = org or os.environ.get(ENV_ORG)
        if verify is None:
            verify = build_verify(ca_bundle or os.environ.get(ENV_CA_BUNDLE))

        self._token_redacted = redact_token(resolved_token)
        self._transport = transport or Transport(
            api=resolved_api,
            token=resolved_token,
            timeout=timeout,
            verify=verify,
            retry=retry,
            integration=integration,
            integration_version=integration_version,
            run_id=run_id,
        )
        self._org = resolved_org
        self._me: Optional[Me] = None
        self._repos_cache: dict[str, list[Repo]] = {}

        # resource namespaces
        self.artifacts = ArtifactsResource(self)
        self.snapshots = SnapshotsResource(self)
        self.releases = ReleasesResource(self)
        self.runs = RunsResource(self)
        self.lineage = LineageResource(self)
        self.usage = UsageResource(self)
        self.service_accounts = ServiceAccountsResource(self)

    @classmethod
    def from_env(cls, **kwargs: Any) -> CAVS:
        """Build a client from ``CAVS_TOKEN`` and ``CAVS_API`` (plus overrides).

        Raises :class:`AuthenticationError` if no token can be resolved.
        """
        client = cls(**kwargs)
        if not resolve_token(kwargs.get("token")):
            raise AuthenticationError("no token found: set CAVS_TOKEN or pass token=")
        return client

    # -- identity / resolution --------------------------------------------

    def me(self, *, refresh: bool = False) -> Me:
        if self._me is None or refresh:
            data = self._transport.request_json("GET", "/users/me")
            self._me = from_api(Me, data.get("user", data))
        return self._me

    def default_org(self) -> str:
        if self._org:
            return self._org
        me = self.me()
        org = me.default_org or (me.orgs[0] if me.orgs else None)
        if not org:
            raise CAVSError("no org available: pass org= or set CAVS_ORG")
        self._org = org
        return org

    def resolve_repo(self, project: str, *, org: Optional[str] = None) -> str:
        """Resolve a ``project`` (repo slug/name/id) to a repository id."""
        the_org = org or self.default_org()
        repos = self._repos_cache.get(the_org)
        if repos is None:
            data = self._transport.request_json(
                "GET", f"/organizations/{the_org}/repositories"
            )
            items = data.get("repositories") or data.get("data") or []
            repos = [from_api(Repo, item) for item in items]
            self._repos_cache[the_org] = repos
        for repo in repos:
            if project in (repo.id, repo.slug, repo.name) and project is not None:
                return repo.id or project
        # fall back to treating the value as a repo id directly
        return project

    # -- lifecycle ---------------------------------------------------------

    def close(self) -> None:
        self._transport.close()

    def __enter__(self) -> CAVS:
        return self

    def __exit__(self, *exc: object) -> None:
        self.close()

    def __repr__(self) -> str:
        return f"CAVS(api={self._transport.api!r}, token={self._token_redacted!r})"
