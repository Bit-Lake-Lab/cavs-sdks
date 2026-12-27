"""Transport behaviour: retries, backoff, Retry-After, error mapping, headers,
and token redaction (CONTRACT §2, §7, §8)."""

from __future__ import annotations

import httpx
import pytest

from cav_hub._http import RetryConfig, Transport, parse_retry_after
from cav_hub.exceptions import (
    AuthenticationError,
    AuthorizationError,
    CAVSError,
    ConflictError,
    NotFoundError,
    QuotaExceededError,
    RateLimitError,
    TemporaryServiceError,
)
from conftest import fast_retry, make_transport

# -- parse_retry_after -------------------------------------------------------


def test_parse_retry_after_seconds():
    assert parse_retry_after("5") == 5.0
    assert parse_retry_after("0") == 0.0
    assert parse_retry_after(None) is None
    assert parse_retry_after("") is None


def test_parse_retry_after_http_date():
    # A date 10s in the future, relative to a fixed 'now'.
    import email.utils

    now = 1_000_000.0
    future = email.utils.formatdate(now + 10, usegmt=True)
    got = parse_retry_after(future, now=now)
    assert got is not None and 9.0 <= got <= 11.0


def test_parse_retry_after_garbage():
    assert parse_retry_after("not-a-date") is None


# -- backoff -----------------------------------------------------------------


def test_backoff_delay_is_bounded_and_deterministic():
    cfg = RetryConfig(base=0.5, factor=2.0, max_backoff=20.0, jitter=lambda: 1.0)
    assert cfg.backoff_delay(0) == 0.5
    assert cfg.backoff_delay(1) == 1.0
    assert cfg.backoff_delay(2) == 2.0
    # capped
    assert cfg.backoff_delay(20) == 20.0


# -- retries -----------------------------------------------------------------


def test_retries_on_500_then_succeeds():
    calls = {"n": 0}

    def handler(_req: httpx.Request) -> httpx.Response:
        calls["n"] += 1
        if calls["n"] < 3:
            return httpx.Response(500, json={"error": {"message": "boom"}})
        return httpx.Response(200, json={"ok": True})

    t = make_transport(handler)
    data = t.request_json("GET", "/users/me")
    assert data == {"ok": True}
    assert calls["n"] == 3


def test_retry_after_header_respected_on_429():
    slept: list[float] = []
    calls = {"n": 0}

    def handler(_req: httpx.Request) -> httpx.Response:
        calls["n"] += 1
        if calls["n"] == 1:
            return httpx.Response(429, headers={"Retry-After": "7"}, json={})
        return httpx.Response(200, json={"ok": True})

    retry = fast_retry(sleep=slept.append)
    t = make_transport(handler, retry=retry)
    t.request_json("GET", "/x")
    assert slept and slept[0] == 7.0


def test_network_error_retried_then_raises_temporary():
    def handler(_req: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("no route")

    t = make_transport(handler)
    with pytest.raises(TemporaryServiceError):
        t.request_json("GET", "/x")


def test_network_error_then_success():
    calls = {"n": 0}

    def handler(_req: httpx.Request) -> httpx.Response:
        calls["n"] += 1
        if calls["n"] == 1:
            raise httpx.ConnectError("flaky")
        return httpx.Response(200, json={"ok": True})

    t = make_transport(handler)
    assert t.request_json("GET", "/x") == {"ok": True}


# -- status -> exception mapping --------------------------------------------


@pytest.mark.parametrize(
    "status,exc",
    [
        (401, AuthenticationError),
        (403, AuthorizationError),
        (404, NotFoundError),
        (409, ConflictError),
        (402, QuotaExceededError),
        (413, QuotaExceededError),
        (429, RateLimitError),
        (400, CAVSError),
    ],
)
def test_status_maps_to_exception(status, exc):
    def handler(_req: httpx.Request) -> httpx.Response:
        return httpx.Response(status, json={"error": {"code": "x", "message": "nope"}})

    # 429 would retry; disable retries so the error surfaces immediately.
    t = make_transport(handler, retry=fast_retry(max_attempts=1))
    with pytest.raises(exc) as ei:
        t.request_json("GET", "/x")
    assert ei.value.status == status


def test_rate_limit_carries_retry_after():
    def handler(_req: httpx.Request) -> httpx.Response:
        return httpx.Response(429, headers={"Retry-After": "3"}, json={})

    t = make_transport(handler, retry=fast_retry(max_attempts=1))
    with pytest.raises(RateLimitError) as ei:
        t.request_json("GET", "/x")
    assert ei.value.retry_after == 3.0


def test_426_version_unsupported_includes_deprecation():
    def handler(_req: httpx.Request) -> httpx.Response:
        return httpx.Response(
            426,
            headers={"X-CAVS-Deprecation": "upgrade the SDK"},
            json={"error": {"message": "too old"}},
        )

    t = make_transport(handler, retry=fast_retry(max_attempts=1))
    with pytest.raises(CAVSError) as ei:
        t.request_json("GET", "/x")
    assert "upgrade the SDK" in str(ei.value)


def test_error_envelope_without_json():
    def handler(_req: httpx.Request) -> httpx.Response:
        return httpx.Response(404, text="plain not found")

    t = make_transport(handler)
    with pytest.raises(NotFoundError):
        t.request_json("GET", "/x")


# -- headers -----------------------------------------------------------------


def test_telemetry_and_auth_headers_present():
    seen: dict[str, str] = {}

    def handler(req: httpx.Request) -> httpx.Response:
        seen.update({k.lower(): v for k, v in req.headers.items()})
        return httpx.Response(200, json={})

    t = make_transport(handler)
    t.request_json("GET", "/x")
    assert seen["authorization"].startswith("Bearer cavs_sk_")
    assert seen["user-agent"].startswith("cavs-python/")
    assert seen["x-cavs-client"] == "python-sdk"
    assert seen["x-cavs-integration"] == "python-sdk"
    assert "x-cavs-integration-version" in seen


def test_idempotency_key_header():
    seen: dict[str, str] = {}

    def handler(req: httpx.Request) -> httpx.Response:
        seen.update({k.lower(): v for k, v in req.headers.items()})
        return httpx.Response(200, json={})

    t = make_transport(handler)
    t.request_json("POST", "/x", json={}, idempotency_key="run-42")
    assert seen["idempotency-key"] == "run-42"


def test_url_building_variants():
    t = Transport(api="https://hub.test/")
    assert t._url("/users/me") == "https://hub.test/api/v1/users/me"
    assert t._url("users/me") == "https://hub.test/api/v1/users/me"
    assert t._url("/healthz") == "https://hub.test/healthz"
    assert t._url("/api/v1/plans") == "https://hub.test/api/v1/plans"
    assert t._url("https://x/y") == "https://x/y"
    t.close()


def test_transport_repr_redacts_token():
    t = Transport(api="https://hub.test", token="cavs_sk_SUPERSECRET1234")
    assert "SUPERSECRET" not in repr(t)
    assert "cavs_sk_" in repr(t)
    t.close()
