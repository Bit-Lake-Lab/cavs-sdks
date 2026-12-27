"""Token resolution and redaction (CONTRACT.md §2).

Resolution order: explicit argument -> ``$CAVS_TOKEN``. (This SDK does not read a
config file; if one is added later it slots in as the last fallback.)
"""

from __future__ import annotations

import os
from typing import Optional

ENV_TOKEN = "CAVS_TOKEN"

# Only the prefix of a token is meaningful; the rest is opaque.
KNOWN_PREFIXES = ("cavs_pat_", "cavs_sk_", "cavs_ci_", "cavs_repo_")

_ELLIPSIS = "…"


def resolve_token(
    explicit: Optional[str] = None, *, env: Optional[dict[str, str]] = None
) -> Optional[str]:
    """Return the first available token, or ``None`` if none is set."""
    if explicit:
        return explicit
    environ = env if env is not None else os.environ
    value = environ.get(ENV_TOKEN)
    if value:
        return value
    return None


def redact_token(token: Optional[str]) -> str:
    """Return a safe, loggable representation of a token.

    Keeps a recognised prefix and the last 4 characters, e.g.
    ``cavs_sk_…abcd``. The full secret is never returned.
    """
    if not token:
        return "<none>"
    for prefix in KNOWN_PREFIXES:
        if token.startswith(prefix) and len(token) > len(prefix):
            last4 = token[-4:] if len(token) >= len(prefix) + 4 else ""
            return f"{prefix}{_ELLIPSIS}{last4}"
    last4 = token[-4:] if len(token) >= 4 else ""
    return f"cavs{_ELLIPSIS}{last4}"
