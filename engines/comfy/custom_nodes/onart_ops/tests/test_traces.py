"""`POST /onart/forget-logs` (traces.py) on ComfyUI v0.44.2's own log interceptor.

The checkout is `ONART_COMFY_ROOT` (default: the engine home's `ComfyUI`); without one the run
fails at collection, never passes silently.
"""

import asyncio
import io
import os
import sys
from collections import deque
from pathlib import Path

import pytest

PACK_DIR = Path(__file__).resolve().parents[1]
COMFY_ROOT = Path(os.environ.get("ONART_COMFY_ROOT") or PACK_DIR.parents[1] / "ComfyUI")
if not COMFY_ROOT.is_dir():
    pytest.fail(
        f"no ComfyUI checkout at {COMFY_ROOT}: set ONART_COMFY_ROOT to one", pytrace=False
    )
sys.path[:0] = [str(COMFY_ROOT), str(PACK_DIR.parent)]

import app.logger as comfy_logger  # noqa: E402
from onart_ops import traces  # noqa: E402


class _Stream(io.TextIOWrapper):
    """A stand-in for sys.stdout: the interceptor wraps its buffer."""

    def __init__(self) -> None:
        super().__init__(io.BytesIO(), encoding="utf-8", line_buffering=True)


@pytest.fixture
def interceptor(monkeypatch: pytest.MonkeyPatch) -> comfy_logger.LogInterceptor:
    """ComfyUI's own interceptor over a fresh deque, as `setup_logger` installs it on stdout."""
    monkeypatch.setattr(comfy_logger, "logs", deque(maxlen=300))
    wrapped = _Stream()
    stream = comfy_logger.LogInterceptor(wrapped)
    stream.wrapped = wrapped  # its buffer closes with it: kept alive as long as the interceptor
    monkeypatch.setattr(comfy_logger, "stdout_interceptor", stream)
    monkeypatch.setattr(comfy_logger, "stderr_interceptor", None)
    return stream


def test_the_route_forgets_the_logged_text_and_the_interceptor_keeps_working(
    interceptor: comfy_logger.LogInterceptor,
) -> None:
    interceptor.write("Failed to validate prompt: a fox, zzqxmarkerqxzz\n")
    interceptor.write("50%|#####")

    asyncio.run(traces.forget_logs_route(None))  # the request is not read

    assert not any("zzqxmarkerqxzz" in entry["m"] for entry in comfy_logger.get_logs())
    # a progress bar's carriage-return write reads the last entry: an empty deque would raise here
    interceptor.write("\r60%|######")
    interceptor.write("next line\n")
    assert [entry["m"] for entry in comfy_logger.get_logs()][-2:] == ["\r60%|######", "next line\n"]
