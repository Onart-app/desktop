"""The pack's entry point puts the door (guard.py) on ComfyUI's app, ahead of its routes.

The checkout is `ONART_COMFY_ROOT` (default: the engine home's `ComfyUI`); without one the run
fails at collection, never passes silently. `PromptServer.instance` is a stand-in over a real app.
"""

import asyncio
import os
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

PACK_DIR = Path(__file__).resolve().parents[1]
COMFY_ROOT = Path(os.environ.get("ONART_COMFY_ROOT") or PACK_DIR.parents[1] / "ComfyUI")
if not COMFY_ROOT.is_dir():
    pytest.fail(
        f"no ComfyUI checkout at {COMFY_ROOT}: set ONART_COMFY_ROOT to one", pytrace=False
    )
sys.path[:0] = [str(COMFY_ROOT), str(PACK_DIR.parent)]

from comfy.cli_args import args as comfy_args  # noqa: E402

# ComfyUI's --cpu, set before anything reads it: no CUDA is initialised.
comfy_args.cpu = True

from aiohttp import web  # noqa: E402
from aiohttp.test_utils import TestClient, TestServer  # noqa: E402
from onart_ops import comfy_entrypoint  # noqa: E402
from onart_ops.guard import SECRET_ENV, SECRET_HEADER  # noqa: E402
from server import PromptServer  # noqa: E402

SECRET = "e" * 40


def test_the_entry_point_guards_every_route_of_the_app_and_leaves_no_secret_behind(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    app = web.Application()
    routes = web.RouteTableDef()
    stand_in = SimpleNamespace(app=app, routes=routes)
    monkeypatch.setattr(PromptServer, "instance", stand_in, raising=False)
    monkeypatch.setenv(SECRET_ENV, SECRET)

    asyncio.run(comfy_entrypoint())  # the loader runs it before the app gets its routes and starts

    assert SECRET_ENV not in os.environ  # no child process of the engine inherits it

    async def check() -> None:
        app.add_routes(routes)  # ComfyUI's add_routes, after the nodes loaded
        async with TestClient(TestServer(app)) as client:
            bare = await client.post("/onart/forget-logs")
            allowed = await client.post("/onart/forget-logs", headers={SECRET_HEADER: SECRET})
            assert bare.status == 401
            assert allowed.status == 200

    asyncio.run(check())
