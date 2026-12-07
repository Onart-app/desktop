"""The skip's ComfyUI glue (skip_node.py) on ComfyUI v0.44.2's own patcher, CPU only.

The checkout is `ONART_COMFY_ROOT` (default: the engine home's `ComfyUI`); without one the run
fails at collection, never passes silently. `PromptServer.instance` is a stand-in.
"""

import asyncio
import math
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

import comfy.patcher_extension as patcher_extension  # noqa: E402
import torch  # noqa: E402
from aiohttp import web  # noqa: E402
from aiohttp.test_utils import TestClient, TestServer  # noqa: E402
from comfy.model_patcher import ModelPatcher  # noqa: E402
from onart_ops import skip_node  # noqa: E402
from server import PromptServer  # noqa: E402

PID = "prompt-1"


def _patcher() -> ModelPatcher:
    cpu = torch.device("cpu")
    return ModelPatcher(torch.nn.Linear(4, 4), load_device=cpu, offload_device=cpu)


def test_the_node_puts_the_wrapper_on_a_clone_and_never_on_the_held_model() -> None:
    held = _patcher()

    (clone,) = skip_node.OnartSkippable.execute(held).args

    kind = patcher_extension.WrappersMP.SAMPLER_SAMPLE
    assert skip_node.KEY in clone.wrappers[kind]
    assert kind not in held.wrappers or skip_node.KEY not in held.wrappers[kind]
    assert clone.model is held.model  # the weights are shared, nothing reloads


def test_the_node_is_always_changed_so_a_skipped_latent_is_never_replayed_from_the_cache() -> None:
    first = skip_node.OnartSkippable.fingerprint_inputs(model=None)
    again = skip_node.OnartSkippable.fingerprint_inputs(model=None)

    assert math.isnan(first) and first != again


def test_the_routes_refuse_a_prompt_the_engine_does_not_run_and_a_prompt_not_sampling(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    queue = SimpleNamespace(get_current_queue=lambda: ([(0, PID, {}, {}, [])], []))
    stand_in = SimpleNamespace(prompt_queue=queue)
    monkeypatch.setattr(PromptServer, "instance", stand_in, raising=False)
    app = web.Application()
    routes = web.RouteTableDef()
    skip_node.register_skip_routes(routes)
    app.add_routes(routes)

    async def check() -> None:
        async with TestClient(TestServer(app)) as client:
            other = await client.post("/onart/skip", json={"prompt_id": "queued-one"})
            assert other.status == 409
            assert (await other.json())["reason"] == "not_running"
            idle = await client.post("/onart/skip", json={"prompt_id": PID})
            assert idle.status == 409
            assert (await idle.json())["reason"] == "not_sampling"
            bare = await client.post("/onart/skip", data="not json")
            assert bare.status == 400
            outcome = await client.get(f"/onart/skip/{PID}")
            assert (await outcome.json()) == {"passes": None}

    asyncio.run(check())
