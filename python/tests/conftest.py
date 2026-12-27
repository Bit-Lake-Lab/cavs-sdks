"""Shared test fixtures: a mock httpx transport, deterministic retries, and
loaders for the cross-SDK vectors in ``spec/contract/``."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Callable

import httpx
import pytest

from cav_hub._http import RetryConfig, Transport
from cav_hub.client import CAVS

TEST_TOKEN = "cavs_sk_TESTSECRETMIDDLE1234"
API = "https://hub.test"

# spec/contract lives two levels up from python/tests.
_CONTRACT_DIR = Path(__file__).resolve().parents[2] / "spec" / "contract"


def load_json(name: str) -> dict[str, Any]:
    return json.loads((_CONTRACT_DIR / name).read_text())


@pytest.fixture(scope="session")
def uri_vectors() -> dict[str, Any]:
    return load_json("uri-vectors.json")


@pytest.fixture(scope="session")
def hash_vectors() -> dict[str, Any]:
    return load_json("hash-vectors.json")


def fast_retry(**over: Any) -> RetryConfig:
    """A retry config that never really sleeps and has deterministic jitter."""
    params: dict[str, Any] = {"sleep": lambda _s: None, "jitter": lambda: 1.0}
    params.update(over)
    return RetryConfig(**params)


Handler = Callable[[httpx.Request], httpx.Response]


def make_transport(handler: Handler, *, token: str | None = TEST_TOKEN,
                   retry: RetryConfig | None = None) -> Transport:
    client = httpx.Client(transport=httpx.MockTransport(handler))
    return Transport(api=API, token=token, retry=retry or fast_retry(), client=client)


def make_client(handler: Handler, *, org: str = "acme", token: str | None = TEST_TOKEN,
                retry: RetryConfig | None = None) -> CAVS:
    transport = make_transport(handler, token=token, retry=retry)
    client = CAVS(transport=transport, org=org, token=token)
    # Pre-seed the repo cache so resolve_repo() does not need an HTTP round-trip;
    # an unknown project then resolves to itself (used verbatim as a repo id).
    client._repos_cache = {org: []}
    return client


class Router:
    """Collects requests and returns canned responses keyed by (METHOD, path).

    Presigned object-storage requests (absolute non-API URLs) are matched by
    ``(METHOD, "presign")`` so tests don't hard-code the storage host.
    """

    def __init__(self) -> None:
        self.calls: list[tuple[str, str]] = []
        self._routes: dict[tuple[str, str], Callable[[httpx.Request], httpx.Response]] = {}
        self._suffix: list[tuple[str, str, Callable[[httpx.Request], httpx.Response]]] = []

    def add(self, method: str, path: str, response: httpx.Response | dict[str, Any],
            status: int = 200) -> Router:
        def responder(_req: httpx.Request) -> httpx.Response:
            if isinstance(response, httpx.Response):
                return response
            return httpx.Response(status, json=response)

        self._routes[(method.upper(), path)] = responder
        return self

    def add_fn(self, method: str, path: str,
               fn: Callable[[httpx.Request], httpx.Response]) -> Router:
        self._routes[(method.upper(), path)] = fn
        return self

    def add_suffix(self, method: str, suffix: str,
                   fn: Callable[[httpx.Request], httpx.Response]) -> Router:
        """Match any API path ending with ``suffix`` (for dynamic id segments)."""
        self._suffix.append((method.upper(), suffix, fn))
        return self

    def __call__(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path
        is_api = request.url.host == "hub.test"
        key = (request.method, path if is_api else "presign")
        self.calls.append((request.method, path if is_api else f"presign:{path}"))
        handler = self._routes.get(key)
        if handler is not None:
            return handler(request)
        if is_api:
            for m, suffix, fn in self._suffix:
                if request.method == m and path.endswith(suffix):
                    return fn(request)
        return httpx.Response(599, json={"error": {"message": f"no route for {key}"}})
