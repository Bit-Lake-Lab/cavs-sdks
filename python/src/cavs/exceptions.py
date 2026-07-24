"""Typed exception hierarchy for the CAVS SDK.

The mapping from HTTP status to exception is defined in CONTRACT.md §8. Every
exception derives from :class:`CAVSError`.

Security (CONTRACT.md §2): exception messages are built only from the server
error envelope and SDK-controlled text. The SDK never places the auth token,
presigned URLs, or full request headers into an exception.
"""

from __future__ import annotations

from typing import Optional


class CAVSError(Exception):
    """Base class for every error raised by the SDK."""

    def __init__(
        self,
        message: str,
        *,
        code: Optional[str] = None,
        status: Optional[int] = None,
        request_id: Optional[str] = None,
    ) -> None:
        super().__init__(message)
        self.message = message
        self.code = code
        self.status = status
        self.request_id = request_id

    def __str__(self) -> str:
        parts = [self.message]
        if self.code:
            parts.append(f"code={self.code}")
        if self.status is not None:
            parts.append(f"status={self.status}")
        if self.request_id:
            parts.append(f"request_id={self.request_id}")
        return " ".join(parts) if len(parts) == 1 else f"{self.message} ({', '.join(parts[1:])})"

    def __repr__(self) -> str:
        return (
            f"{type(self).__name__}(message={self.message!r}, code={self.code!r}, "
            f"status={self.status!r}, request_id={self.request_id!r})"
        )


class AuthenticationError(CAVSError):
    """401 — the token is missing, malformed or invalid."""


class AuthorizationError(CAVSError):
    """403 — the token is valid but not permitted to perform the action."""


class NotFoundError(CAVSError):
    """404 — the requested resource does not exist."""


class ConflictError(CAVSError):
    """409 — the request conflicts with the current state."""


class RateLimitError(CAVSError):
    """429 — too many requests. Honour ``Retry-After``."""

    def __init__(
        self, message: str, *, retry_after: Optional[float] = None, **kwargs: object
    ) -> None:
        super().__init__(message, **kwargs)  # type: ignore[arg-type]
        self.retry_after = retry_after


class QuotaExceededError(CAVSError):
    """413 / 402 — a storage or plan quota has been exceeded."""


class ChecksumError(CAVSError):
    """A downloaded object's sha256 did not match its oid."""


class UploadError(CAVSError):
    """A transport-level failure while uploading object bytes."""


class DownloadError(CAVSError):
    """A transport-level failure while downloading object bytes."""


class TemporaryServiceError(CAVSError):
    """5xx or a network error. Retried automatically before surfacing."""
