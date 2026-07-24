"""Content hashing and the upload / download data plane (CONTRACT.md §3, §5).

* ``sha256_file`` / ``sha256_reader`` compute the oid by streaming in 64 KiB
  chunks — the whole file is never held in memory.
* ``upload_files`` runs the session -> authorize -> PUT -> complete -> finalize
  choreography, skipping objects the Hub already has (dedup / resume).
* ``download_object`` streams to a deterministic temp file while hashing,
  verifies ``sha256 == oid`` (raising :class:`ChecksumError` and removing the
  temp on mismatch), then atomically renames into place.
"""

from __future__ import annotations

import hashlib
import os
from dataclasses import dataclass
from pathlib import Path
from typing import IO, Any, Callable, Optional

from ._http import Transport, _is_cancelled
from .exceptions import ChecksumError, DownloadError, UploadError

CHUNK_SIZE = 64 * 1024

ProgressCallback = Callable[[int, int], None]


# --------------------------------------------------------------------------
# hashing
# --------------------------------------------------------------------------


def sha256_reader(reader: IO[bytes], *, chunk_size: int = CHUNK_SIZE) -> str:
    """Stream ``reader`` and return the lowercase hex sha256 (the oid)."""
    h = hashlib.sha256()
    while True:
        chunk = reader.read(chunk_size)
        if not chunk:
            break
        h.update(chunk)
    return h.hexdigest()


def sha256_file(path: os.PathLike[str] | str, *, chunk_size: int = CHUNK_SIZE) -> str:
    """Stream a file from disk and return its oid."""
    with open(path, "rb") as fh:
        return sha256_reader(fh, chunk_size=chunk_size)


# --------------------------------------------------------------------------
# path handling / traversal guard
# --------------------------------------------------------------------------


@dataclass
class UploadFile:
    path: Path
    arcname: str
    oid: str
    size: int


def _safe_relative(base: Path, member: str) -> Path:
    """Join ``member`` under ``base``, refusing anything that escapes ``base``.

    Guards against path traversal (``../``), absolute members and symlink
    escapes (CONTRACT.md §2).
    """
    base = base.resolve()
    candidate = (base / member).resolve()
    try:
        candidate.relative_to(base)
    except ValueError:
        raise UploadError(f"unsafe path escapes destination: {member!r}")
    return candidate


def collect_files(path: os.PathLike[str] | str) -> list[tuple[Path, str]]:
    """Return ``(absolute_path, arcname)`` pairs for a file or directory tree.

    ``arcname`` is the POSIX-style path relative to the upload root. Directory
    walks reject any member that resolves outside the root.
    """
    root = Path(path)
    if not root.exists():
        raise UploadError(f"path does not exist: {root}")

    if root.is_file():
        return [(root.resolve(), root.name)]

    base = root.resolve()
    out: list[tuple[Path, str]] = []
    for dirpath, _dirnames, filenames in os.walk(base):
        for fn in sorted(filenames):
            abs_path = Path(dirpath) / fn
            rel = abs_path.resolve().relative_to(base)
            # Re-validate through the guard to catch symlinked escapes.
            _safe_relative(base, str(rel))
            out.append((abs_path, rel.as_posix()))
    out.sort(key=lambda t: t[1])
    return out


def prepare_upload_files(path: os.PathLike[str] | str) -> list[UploadFile]:
    """Hash every file under ``path`` up front (fail fast before opening a session)."""
    files: list[UploadFile] = []
    for abs_path, arcname in collect_files(path):
        size = abs_path.stat().st_size
        oid = sha256_file(abs_path)
        files.append(UploadFile(path=abs_path, arcname=arcname, oid=oid, size=size))
    return files


# --------------------------------------------------------------------------
# upload choreography
# --------------------------------------------------------------------------


def upload_files(
    transport: Transport,
    repo: str,
    files: list[UploadFile],
    *,
    descriptor: dict[str, Any],
    idempotency_key: str,
    on_progress: Optional[ProgressCallback] = None,
    cancel: Optional[Any] = None,
) -> dict[str, Any]:
    """Run the full upload choreography and return the finalize payload."""
    if not files:
        raise UploadError("nothing to upload: no files found")

    _check_cancel(cancel)

    # 1. open session
    session_resp = transport.request_json(
        "POST",
        f"/repositories/{repo}/uploads",
        json={"expected_objects": len(files)},
        idempotency_key=idempotency_key,
    )
    session = session_resp.get("session_id") or session_resp.get("session")
    if not session:
        raise UploadError("upload session response missing session_id")

    # 2. authorize objects (unique oids). This also drives dedup/resume: the
    #    server reports exists=true for oids it already stores.
    by_oid: dict[str, UploadFile] = {}
    for f in files:
        by_oid.setdefault(f.oid, f)
    objects_payload = [{"oid": oid, "size": f.size} for oid, f in by_oid.items()]

    auth_resp = transport.request_json(
        "POST",
        f"/repositories/{repo}/uploads/{session}/objects",
        json={"objects": objects_payload},
    )
    results = auth_resp.get("objects", [])

    total_to_upload = sum(
        by_oid[r["oid"]].size for r in results if not r.get("exists") and r.get("upload_url")
    )
    done = 0

    # 3-5. upload + complete each object the Hub is missing
    for r in results:
        _check_cancel(cancel)
        oid = r["oid"]
        if r.get("error"):
            raise UploadError(f"authorize failed for {oid}: {r['error']}", code="authorize_failed")
        if r.get("exists"):
            continue  # dedup / resume: already stored, skip the PUT
        upload_url = r.get("upload_url")
        if not upload_url:
            raise UploadError(f"no upload_url for {oid}")
        f = by_oid[oid]

        resp = transport.put_presigned(
            upload_url,
            _file_opener(f.path),
            f.size,
            on_progress=on_progress,
            cancel=cancel,
            base_done=done,
            total=total_to_upload,
        )
        if resp.status_code >= 400:
            resp.close()
            raise UploadError(
                f"presigned PUT failed for {oid} with status {resp.status_code}",
                status=resp.status_code,
            )
        resp.close()
        done += f.size

        transport.request_json(
            "POST",
            f"/repositories/{repo}/uploads/{session}/objects/{oid}/complete",
            json={"size": f.size},
        )

    _check_cancel(cancel)

    # 6. finalize (idempotent) -> creates the artifact version + dedup stats
    finalize = transport.request_json(
        "POST",
        f"/repositories/{repo}/uploads/{session}/finalize",
        json=descriptor,
        idempotency_key=idempotency_key,
    )
    return finalize


# --------------------------------------------------------------------------
# download
# --------------------------------------------------------------------------


def download_object(
    transport: Transport,
    oid: str,
    download_url: str,
    dest: os.PathLike[str] | str,
    *,
    on_progress: Optional[ProgressCallback] = None,
    cancel: Optional[Any] = None,
    force: bool = False,
) -> Path:
    """Stream one object to ``dest``, verifying ``sha256 == oid``.

    Writes to a deterministic ``.part`` temp beside ``dest``, hashes while
    writing, verifies, then atomically renames. On any failure (including a
    checksum mismatch or cancellation) the temp file is removed.
    """
    dest_path = Path(dest)
    if dest_path.exists() and not force:
        return dest_path

    dest_path.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest_path.parent / f".{dest_path.name}.cavs-{oid[:16]}.part"

    h = hashlib.sha256()
    total = 0
    try:
        with transport.stream_presigned(download_url) as resp:
            if resp.status_code >= 400:
                raise DownloadError(
                    f"download failed for {oid} with status {resp.status_code}",
                    status=resp.status_code,
                )
            content_length = resp.headers.get("Content-Length")
            expected = int(content_length) if content_length else 0
            with open(tmp, "wb") as out:
                for chunk in resp.iter_bytes(CHUNK_SIZE):
                    _check_cancel(cancel, kind="download")
                    out.write(chunk)
                    h.update(chunk)
                    total += len(chunk)
                    if on_progress is not None:
                        on_progress(total, expected or total)
    except BaseException:
        _remove(tmp)
        raise

    computed = h.hexdigest()
    if computed != oid:
        _remove(tmp)
        raise ChecksumError(
            f"checksum mismatch for object: expected {oid}, got {computed}",
            code="checksum_mismatch",
        )

    os.replace(tmp, dest_path)
    return dest_path


# --------------------------------------------------------------------------
# helpers
# --------------------------------------------------------------------------


def _file_opener(path: Path) -> Callable[[], IO[bytes]]:
    """Return a zero-arg opener so ``put_presigned`` can rewind and retry."""

    def open_it() -> IO[bytes]:
        return open(path, "rb")

    return open_it


def _check_cancel(cancel: Optional[Any], *, kind: str = "upload") -> None:
    if _is_cancelled(cancel):
        if kind == "download":
            raise DownloadError("download cancelled")
        raise UploadError("upload cancelled")


def _remove(path: Path) -> None:
    try:
        path.unlink()
    except FileNotFoundError:
        pass
    except OSError:  # pragma: no cover
        pass
