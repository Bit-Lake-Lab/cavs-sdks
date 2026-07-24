"""CAVS — official Python SDK for CAVS Hub.

See ``CONTRACT.md`` for the canonical wire contract this package implements.
"""

from __future__ import annotations

from ._version import __version__
from .client import CAVS
from .exceptions import (
    AuthenticationError,
    AuthorizationError,
    CAVSError,
    ChecksumError,
    ConflictError,
    DownloadError,
    NotFoundError,
    QuotaExceededError,
    RateLimitError,
    TemporaryServiceError,
    UploadError,
)
from .models import (
    Artifact,
    ArtifactVersion,
    AuthorizedDownload,
    AuthorizedUpload,
    Me,
    Org,
    Release,
    Repo,
    Run,
    ServiceAccount,
    Snapshot,
    UploadResult,
    Usage,
)
from .transfer import sha256_file, sha256_reader
from .uri import ParsedURI, URIError, format_uri, parse

__all__ = [
    "__version__",
    "CAVS",
    # exceptions
    "CAVSError",
    "AuthenticationError",
    "AuthorizationError",
    "NotFoundError",
    "ConflictError",
    "RateLimitError",
    "QuotaExceededError",
    "ChecksumError",
    "UploadError",
    "DownloadError",
    "TemporaryServiceError",
    # models
    "Me",
    "Org",
    "Repo",
    "Artifact",
    "ArtifactVersion",
    "UploadResult",
    "Release",
    "Snapshot",
    "Run",
    "Usage",
    "ServiceAccount",
    "AuthorizedUpload",
    "AuthorizedDownload",
    # uri
    "parse",
    "format_uri",
    "ParsedURI",
    "URIError",
    # hashing
    "sha256_file",
    "sha256_reader",
]
