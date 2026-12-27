"""Telemetry headers sent on every request (CONTRACT.md §7)."""

from __future__ import annotations

from typing import Optional

from ._version import __version__

CLIENT_ID = "python-sdk"
DEFAULT_INTEGRATION = "python-sdk"


def user_agent(version: str = __version__) -> str:
    return f"cavs-python/{version}"


def telemetry_headers(
    *,
    version: str = __version__,
    integration: str = DEFAULT_INTEGRATION,
    integration_version: Optional[str] = None,
    run_id: Optional[str] = None,
) -> dict[str, str]:
    """Build the ``X-CAVS-*`` and ``User-Agent`` headers for a request.

    ``integration`` defaults to this client's id (``python-sdk``); integrations
    layered on top (mlflow, github-actions, ...) override it.
    """
    headers = {
        "User-Agent": user_agent(version),
        "X-CAVS-Client": CLIENT_ID,
        "X-CAVS-Integration": integration,
        "X-CAVS-Integration-Version": integration_version or version,
    }
    if run_id:
        headers["X-CAVS-Run-ID"] = run_id
    return headers
