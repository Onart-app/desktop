"""Keeps pytest's temp files off the system drive.

pytest puts ``tmp_path`` under ``tempfile.gettempdir()`` (``%TEMP%``, on C:) unless
PYTEST_DEBUG_TEMPROOT is set. Both point at ``engines/comfy/cache/pytest`` (gitignored); the
base temp dir is resolved lazily, so setting them at conftest import is early enough.
"""

import os
import tempfile
from pathlib import Path

TEMP_ROOT = Path(__file__).resolve().parents[3] / "cache" / "pytest"
TEMP_ROOT.mkdir(parents=True, exist_ok=True)
os.environ["PYTEST_DEBUG_TEMPROOT"] = str(TEMP_ROOT)
for name in ("TEMP", "TMP", "TMPDIR"):
    os.environ[name] = str(TEMP_ROOT)
tempfile.tempdir = str(TEMP_ROOT)
