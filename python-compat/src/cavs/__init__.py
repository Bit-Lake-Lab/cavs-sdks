"""Renamed: the CAVS Hub SDK is now ``cav_hub`` (``pip install cav-hub``).

``import cavs`` and ``from cavs.<module> import ...`` keep working: each name
here is ``cav_hub``'s.
"""

from __future__ import annotations

import importlib
import sys
import warnings

import cav_hub
from cav_hub import *  # noqa: F401,F403
from cav_hub import __all__, __version__  # noqa: F401

warnings.warn(
    "the 'cavs' package is now 'cav-hub': run `pip install cav-hub` and "
    "`from cav_hub import CAVS`",
    DeprecationWarning,
    stacklevel=2,
)

for _name in (
    "_http", "_version", "auth", "client", "exceptions", "models", "telemetry",
    "transfer", "uri", "resources", "resources._base", "resources.artifacts",
    "resources.lineage", "resources.releases", "resources.runs",
    "resources.service_accounts", "resources.snapshots", "resources.usage",
):
    sys.modules[f"{__name__}.{_name}"] = importlib.import_module(f"cav_hub.{_name}")
del _name, cav_hub, importlib, sys, warnings
