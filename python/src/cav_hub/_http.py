"""HTTP transport built on httpx (CONTRACT.md §2, §7, §8).

Responsibilities:

* attach ``Authorization: Bearer`` and telemetry headers to every control-plane
  call (never to presigned object-storage URLs);
* retry <=4 attempts on 429/5xx/network with exponential backoff + jitter,
  honouring ``Retry-After`` (capped ~30s);
* always set timeouts, verify TLS (honouring ``CAVS_CA_BUNDLE``) and bound
  redirects (<=5);
* parse the error envelope into typed exceptions;
* never log the token, presigned URLs, or full headers.
"""

from __future__ import annotations

import email.utils
import random
import time
from collections.abc import Iterable, Iterator
from dataclasses import dataclass
from typing import Any, Callable, Optional
from urllib.parse import urljoin

import httpx

from ._version import __version__
from .auth import redact_token
from .exceptions import (
    AuthenticationError,
    AuthorizationError,
    CAVSError,
    ConflictError,
    NotFoundError,
    QuotaExceededError,
    RateLimitError,
    TemporaryServiceError,
)
from .telemetry import telemetry_headers

# The Hub is served from the main domain, not an `api.` subdomain: nginx proxies
# /api/ to the control plane. This used to be `api.cavs.dev`, a hostname that has
# never had a DNS record, so a client built without CAVS_API failed to resolve.
DEFAULT_API = "https://cavsnode.com"
API_PREFIX = "/api/v1"

# Statuses that trigger an automatic retry.
_RETRY_STATUSES = frozenset({429, 500, 502, 503, 504})

_RETRY_AFTER_CAP = 30.0


def parse_retry_after(value: Optional[str], *, now: Optional[float] = None) -> Optional[float]:
    """Parse a ``Retry-After`` header (delta-seconds or HTTP-date) to seconds."""
    if not value:
        return None
    value = value.strip()
    try:
        seconds = float(value)
        return max(0.0, seconds)
    except ValueError:
        pass
    try:
        dt = email.utils.parsedate_to_datetime(value)
    except (TypeError, ValueError):
        return None
    if dt is None:
        return None
    current = now if now is not None else time.time()
    delta = dt.timestamp() - current
    return max(0.0, delta)


@dataclass
class RetryConfig:
    """Backoff configuration. Injectable ``sleep``/``jitter`` make it testable."""

    max_attempts: int = 4  # CONTRACT §8: up to 4 attempts (1 initial + 3 retries)
    base: float = 0.5
    factor: float = 2.0
    max_backoff: float = 20.0
    retry_after_cap: float = _RETRY_AFTER_CAP
    sleep: Callable[[float], None] = time.sleep
    jitter: Callable[[], float] = random.random

    def backoff_delay(self, attempt: int) -> float:
        """Full-jitter exponential backoff for a 0-based attempt index."""
        raw = self.base * (self.factor**attempt)
        capped = min(self.max_backoff, raw)
        return capped * self.jitter()


class Transport:
    def __init__(
        self,
        *,
        api: str = DEFAULT_API,
        token: Optional[str] = None,
        timeout: float = 30.0,
        verify: Any = True,
        max_redirects: int = 5,
        retry: Optional[RetryConfig] = None,
        integration: str = "python-sdk",
        integration_version: Optional[str] = None,
        run_id: Optional[str] = None,
        client: Optional[httpx.Client] = None,
    ) -> None:
        self.api = api.rstrip("/")
        self._token = token
        self.retry = retry or RetryConfig()
        self.integration = integration
        self.integration_version = integration_version
        self.run_id = run_id
        redirects = min(max_redirects, 5)
        self._client = client or httpx.Client(
            timeout=timeout,
            verify=verify,
            follow_redirects=True,
            max_redirects=redirects,
        )

    # -- lifecycle ---------------------------------------------------------

    def close(self) -> None:
        self._client.close()

    def __enter__(self) -> Transport:
        return self

    def __exit__(self, *exc: object) -> None:
        self.close()

    def __repr__(self) -> str:
        # Never leak the token.
        return f"Transport(api={self.api!r}, token={redact_token(self._token)!r})"

    # -- headers -----------------------------------------------------------

    def _headers(
        self, *, idempotency_key: Optional[str] = None, extra: Optional[dict[str, str]] = None
    ) -> dict[str, str]:
        headers = telemetry_headers(
            version=__version__,
            integration=self.integration,
            integration_version=self.integration_version,
            run_id=self.run_id,
        )
        if self._token:
            headers["Authorization"] = f"Bearer {self._token}"
        if idempotency_key:
            headers["Idempotency-Key"] = idempotency_key
        if extra:
            headers.update(extra)
        return headers

    def _url(self, path: str) -> str:
        if path.startswith(("http://", "https://")):
            return path
        if path.startswith("/api/") or path == "/healthz" or path.startswith("/healthz"):
            return f"{self.api}{path}"
        return f"{self.api}{API_PREFIX}{path if path.startswith('/') else '/' + path}"

    # -- core request with retries ----------------------------------------

    def request(
        self,
        method: str,
        path: str,
        *,
        json: Any = None,
        params: Optional[dict[str, Any]] = None,
        idempotency_key: Optional[str] = None,
    ) -> httpx.Response:
        url = self._url(path)
        headers = self._headers(idempotency_key=idempotency_key)
        response: Optional[httpx.Response] = None

        for attempt in range(self.retry.max_attempts):
            is_last = attempt == self.retry.max_attempts - 1
            try:
                response = self._client.request(
                    method, url, json=json, params=params, headers=headers
                )
            except httpx.HTTPError as exc:
                if is_last:
                    raise TemporaryServiceError(
                        f"network error contacting CAVS: {type(exc).__name__}"
                    ) from exc
                self.retry.sleep(self.retry.backoff_delay(attempt))
                continue

            if response.status_code in _RETRY_STATUSES and not is_last:
                retry_after = parse_retry_after(response.headers.get("Retry-After"))
                if retry_after is not None:
                    delay = min(retry_after, self.retry.retry_after_cap)
                else:
                    delay = self.retry.backoff_delay(attempt)
                response.close()
                self.retry.sleep(delay)
                continue
            break

        assert response is not None  # loop either returns, raises, or breaks with a response
        self._raise_for_status(response)
        return response

    def request_json(
        self,
        method: str,
        path: str,
        *,
        json: Any = None,
        params: Optional[dict[str, Any]] = None,
        idempotency_key: Optional[str] = None,
    ) -> dict[str, Any]:
        resp = self.request(
            method, path, json=json, params=params, idempotency_key=idempotency_key
        )
        if not resp.content:
            return {}
        data = resp.json()
        if isinstance(data, dict):
            return data
        return {"data": data}

    # -- presigned object storage (no auth / telemetry headers) -----------

    def put_presigned(
        self,
        url: str,
        open_stream: Callable[[], Any],
        size: int,
        *,
        on_progress: Optional[Callable[[int, int], None]] = None,
        cancel: Optional[Any] = None,
        base_done: int = 0,
        total: Optional[int] = None,
    ) -> httpx.Response:
        """PUT raw bytes to a presigned URL, retrying with a rewound stream."""
        total = total if total is not None else size
        for attempt in range(self.retry.max_attempts):
            is_last = attempt == self.retry.max_attempts - 1
            fh = open_stream()
            try:
                content = _progress_stream(fh, on_progress, cancel, base_done, total)
                resp = self._client.request(
                    "PUT",
                    url,
                    content=content,
                    headers={"Content-Length": str(size)},
                )
            except httpx.HTTPError as exc:
                if is_last:
                    raise TemporaryServiceError(
                        f"network error during upload: {type(exc).__name__}"
                    ) from exc
                self.retry.sleep(self.retry.backoff_delay(attempt))
                continue
            finally:
                _safe_close(fh)

            if resp.status_code in _RETRY_STATUSES and not is_last:
                resp.close()
                self.retry.sleep(self.retry.backoff_delay(attempt))
                continue
            return resp
        raise TemporaryServiceError("upload exhausted retries")  # pragma: no cover

    def stream_presigned(self, url: str) -> Any:
        """Return a streaming GET context manager for a presigned URL."""
        return self._client.stream("GET", url)

    # -- error mapping -----------------------------------------------------

    def _raise_for_status(self, resp: httpx.Response) -> None:
        status = resp.status_code
        if status < 400:
            return

        code, message = _parse_error_envelope(resp)
        request_id = resp.headers.get("X-Request-ID") or resp.headers.get("X-Request-Id")

        if status == 401:
            raise AuthenticationError(message, code=code, status=status, request_id=request_id)
        if status == 403:
            raise AuthorizationError(message, code=code, status=status, request_id=request_id)
        if status == 404:
            raise NotFoundError(message, code=code, status=status, request_id=request_id)
        if status == 409:
            raise ConflictError(message, code=code, status=status, request_id=request_id)
        if status in (402, 413):
            raise QuotaExceededError(message, code=code, status=status, request_id=request_id)
        if status == 429:
            retry_after = parse_retry_after(resp.headers.get("Retry-After"))
            raise RateLimitError(
                message, retry_after=retry_after, code=code, status=status, request_id=request_id
            )
        if status == 426:
            deprecation = resp.headers.get("X-CAVS-Deprecation")
            msg = f"{message} {deprecation}".strip() if deprecation else message
            raise CAVSError(
                msg, code=code or "version_unsupported", status=status, request_id=request_id
            )
        if status >= 500:
            raise TemporaryServiceError(message, code=code, status=status, request_id=request_id)
        raise CAVSError(message, code=code, status=status, request_id=request_id)


def _parse_error_envelope(resp: httpx.Response) -> tuple[Optional[str], str]:
    default = f"request failed with status {resp.status_code}"
    try:
        body = resp.json()
    except Exception:
        return None, default
    if isinstance(body, dict):
        err = body.get("error")
        if isinstance(err, dict):
            return err.get("code"), err.get("message") or default
        if isinstance(err, str):
            return None, err
    return None, default


def _progress_stream(
    fh: Any,
    on_progress: Optional[Callable[[int, int], None]],
    cancel: Optional[Any],
    base_done: int,
    total: int,
    chunk_size: int = 64 * 1024,
) -> Iterator[bytes]:
    done = base_done
    while True:
        if _is_cancelled(cancel):
            from .exceptions import UploadError

            raise UploadError("upload cancelled")
        chunk = fh.read(chunk_size)
        if not chunk:
            break
        done += len(chunk)
        if on_progress is not None:
            on_progress(done, total)
        yield chunk


def _is_cancelled(cancel: Optional[Any]) -> bool:
    if cancel is None:
        return False
    is_set = getattr(cancel, "is_set", None)
    if callable(is_set):
        return bool(is_set())
    return bool(cancel)


def _safe_close(fh: Any) -> None:
    close = getattr(fh, "close", None)
    if callable(close):
        try:
            close()
        except Exception:  # pragma: no cover
            pass


def build_verify(ca_bundle: Optional[str]) -> Any:
    """Return an httpx ``verify`` value honouring ``CAVS_CA_BUNDLE``."""
    if ca_bundle:
        return ca_bundle
    return True


def iter_response_bytes(resp: httpx.Response, chunk_size: int = 64 * 1024) -> Iterable[bytes]:
    return resp.iter_bytes(chunk_size)


def join_url(base: str, path: str) -> str:  # pragma: no cover - helper kept for parity
    return urljoin(base, path)
