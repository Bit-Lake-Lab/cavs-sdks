"""Data models returned by the SDK.

Every model is a lightweight dataclass. All fields are optional with ``None``
defaults so a model can be built from a partial server payload via
:func:`from_api`, which ignores keys it does not recognise and keeps the raw
payload on ``.raw`` for forward compatibility.
"""

from __future__ import annotations

import dataclasses
from dataclasses import dataclass, field, fields
from typing import Any, Optional, TypeVar

T = TypeVar("T")


def from_api(cls: type[T], data: dict[str, Any]) -> T:
    """Build a dataclass ``cls`` from a server payload, ignoring unknown keys."""
    known = {f.name for f in fields(cls)}  # type: ignore[arg-type]
    kwargs = {k: v for k, v in data.items() if k in known}
    obj = cls(**kwargs)
    if "raw" in known:
        object.__setattr__(obj, "raw", data)
    return obj


@dataclass
class Me:
    id: Optional[str] = None
    username: Optional[str] = None
    email: Optional[str] = None
    default_org: Optional[str] = None
    orgs: list[str] = field(default_factory=list)
    raw: dict[str, Any] = field(default_factory=dict)


@dataclass
class Org:
    id: Optional[str] = None
    slug: Optional[str] = None
    name: Optional[str] = None
    raw: dict[str, Any] = field(default_factory=dict)


@dataclass
class Repo:
    id: Optional[str] = None
    slug: Optional[str] = None
    name: Optional[str] = None
    org: Optional[str] = None
    generation: Optional[int] = None
    raw: dict[str, Any] = field(default_factory=dict)


@dataclass
class Artifact:
    artifact_id: Optional[str] = None
    name: Optional[str] = None
    kind: Optional[str] = None
    project: Optional[str] = None
    org: Optional[str] = None
    latest_version: Optional[str] = None
    raw: dict[str, Any] = field(default_factory=dict)


@dataclass
class ArtifactVersion:
    artifact_id: Optional[str] = None
    version: Optional[str] = None
    sha256: Optional[str] = None
    reference: Optional[str] = None
    metadata: dict[str, Any] = field(default_factory=dict)
    labels: list[str] = field(default_factory=list)
    logical_bytes: Optional[int] = None
    physical_bytes: Optional[int] = None
    raw: dict[str, Any] = field(default_factory=dict)


@dataclass
class UploadResult:
    artifact_id: Optional[str] = None
    reference: Optional[str] = None
    version: Optional[str] = None
    sha256: Optional[str] = None
    logical_bytes: Optional[int] = None
    physical_bytes: Optional[int] = None
    deduplicated_bytes: Optional[int] = None
    deduplication_ratio: Optional[float] = None
    raw: dict[str, Any] = field(default_factory=dict)


@dataclass
class Release:
    tag: Optional[str] = None
    reference: Optional[str] = None
    created_at: Optional[str] = None
    raw: dict[str, Any] = field(default_factory=dict)


@dataclass
class Snapshot:
    id: Optional[str] = None
    generation: Optional[int] = None
    created_at: Optional[str] = None
    raw: dict[str, Any] = field(default_factory=dict)


@dataclass
class Run:
    id: Optional[str] = None
    name: Optional[str] = None
    system: Optional[str] = None
    status: Optional[str] = None
    metadata: dict[str, Any] = field(default_factory=dict)
    raw: dict[str, Any] = field(default_factory=dict)


@dataclass
class Usage:
    logical_bytes: Optional[int] = None
    physical_bytes: Optional[int] = None
    deduplicated_bytes: Optional[int] = None
    deduplication_ratio: Optional[float] = None
    artifact_count: Optional[int] = None
    raw: dict[str, Any] = field(default_factory=dict)


@dataclass
class ServiceAccount:
    id: Optional[str] = None
    name: Optional[str] = None
    disabled: Optional[bool] = None
    key: Optional[str] = None  # only present once, right after key creation
    raw: dict[str, Any] = field(default_factory=dict)


@dataclass
class AuthorizedUpload:
    oid: str
    upload_url: Optional[str] = None
    exists: bool = False
    error: Optional[str] = None


@dataclass
class AuthorizedDownload:
    oid: str
    download_url: Optional[str] = None
    error: Optional[str] = None


def as_dict(obj: Any) -> dict[str, Any]:
    """Shallow dataclass -> dict, dropping the ``raw`` mirror."""
    d = dataclasses.asdict(obj)
    d.pop("raw", None)
    return d
