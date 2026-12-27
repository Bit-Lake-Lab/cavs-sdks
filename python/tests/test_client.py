"""Client construction, org/repo resolution, and credential safety."""

from __future__ import annotations

import httpx
import pytest

from cav_hub import CAVS
from cav_hub.auth import redact_token, resolve_token
from cav_hub.client import CAVS as ClientCAVS
from cav_hub.exceptions import AuthenticationError, CAVSError
from conftest import Router, make_transport


def test_from_env_requires_token(monkeypatch):
    monkeypatch.delenv("CAVS_TOKEN", raising=False)
    with pytest.raises(AuthenticationError):
        CAVS.from_env()


def test_from_env_reads_env(monkeypatch):
    monkeypatch.setenv("CAVS_TOKEN", "cavs_sk_fromenv1234")
    monkeypatch.setenv("CAVS_API", "https://hub.test")
    client = CAVS.from_env()
    assert client._transport.api == "https://hub.test"
    client.close()


def test_client_repr_redacts_token():
    client = ClientCAVS(token="cavs_sk_SECRETMIDDLE1234", org="acme")
    text = repr(client)
    assert "SECRETMIDDLE" not in text
    assert "cavs_sk_" in text
    client.close()


def test_resolve_repo_matches_slug():
    r = Router()
    r.add("GET", "/api/v1/organizations/acme/repositories",
          {"repositories": [{"id": "repo-xyz", "slug": "vision", "name": "Vision"}]})
    t = make_transport(r)
    client = ClientCAVS(transport=t, org="acme", token="cavs_sk_x")
    assert client.resolve_repo("vision") == "repo-xyz"
    # cached: a second call does not re-fetch
    assert client.resolve_repo("Vision") == "repo-xyz"
    # unknown project falls through to itself
    assert client.resolve_repo("repo-direct") == "repo-direct"


def test_default_org_from_me():
    r = Router()
    r.add("GET", "/api/v1/users/me",
          {"user": {"id": "u1", "default_org": "acme-ai", "orgs": ["acme-ai"]}})
    t = make_transport(r)
    client = ClientCAVS(transport=t, token="cavs_sk_x")  # no org
    assert client.default_org() == "acme-ai"
    assert client.me().id == "u1"  # cached, no second call needed


def test_default_org_missing_raises():
    r = Router()
    r.add("GET", "/api/v1/users/me", {"user": {"id": "u1", "orgs": []}})
    t = make_transport(r)
    client = ClientCAVS(transport=t, token="cavs_sk_x")
    with pytest.raises(CAVSError):
        client.default_org()


# -- auth helpers ------------------------------------------------------------


def test_resolve_token_precedence(monkeypatch):
    monkeypatch.setenv("CAVS_TOKEN", "cavs_sk_env")
    assert resolve_token("cavs_sk_explicit") == "cavs_sk_explicit"
    assert resolve_token(None) == "cavs_sk_env"
    assert resolve_token(None, env={}) is None


def test_redact_token_forms():
    assert redact_token(None) == "<none>"
    assert redact_token("cavs_sk_ABCDEFGH1234") == "cavs_sk_…1234"
    assert redact_token("cavs_pat_ZZZZ9999") == "cavs_pat_…9999"
    # unknown prefix still redacts the body
    red = redact_token("some_other_token_XYZW")
    assert "some_other_token" not in red


def test_error_never_leaks_token_end_to_end():
    token = "cavs_sk_DONOTLEAKSECRET9999"

    def handler(_req: httpx.Request) -> httpx.Response:
        return httpx.Response(401, json={"error": {"message": "bad token"}})

    from cav_hub._http import Transport

    client = httpx.Client(transport=httpx.MockTransport(handler))
    t = Transport(api="https://hub.test", token=token, client=client)
    with pytest.raises(AuthenticationError) as ei:
        t.request_json("GET", "/users/me")
    assert "DONOTLEAKSECRET" not in str(ei.value)
    assert "DONOTLEAKSECRET" not in repr(ei.value)
