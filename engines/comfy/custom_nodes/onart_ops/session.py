"""The anonymous session's pictures kept in the engine's memory, never on its disk.

A session job's graph ends in `OnartSaveMemory`,
which keeps the PNG here (no metadata, no `ui`: nothing reaches `/history` or the `executed`
message), and reads its inputs through `OnartLoadMemory` from what the studio stashed before
the run. Routes: `POST /onart/take/<prompt_id>` pops the oldest picture of a prompt (a pop, so
not a GET), `POST /onart/stash?key=<name>` keeps a raw body under its key,
`POST /onart/forget-memory` drops the takes of prompts and the stashed keys it is given, or all
of both with `{"all": true}` (the session's end: a forget that failed leaves no plaintext behind). A
key is the input's content name (`<sha256>.<ext>`), the value the graph's `image` carries. Takes
are bounded: the oldest prompt goes past `PROMPTS_KEPT` (the studio forgets a job right after it
ends: only the latest few live); the stash is not, its owners are the job's `forget` and the
end's clear-all.
"""

import itertools
import re
import threading
import uuid
from collections import OrderedDict
from collections.abc import Iterable
from typing import Any

import torch
from aiohttp import web
from comfy_api.latest import io

from .pictures import decode_picture, encode_png, to_uint8

LOAD_NODE = "OnartLoadMemory"
PROMPTS_KEPT = 32
# A plain file name: what `stageInputs` accepts, so a key is never a path.
KEY_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$")


class OnartNotStashed(RuntimeError):
    """A job asked for an input that was not stashed; the message is its key."""


_lock = threading.Lock()
# Written on the worker thread (a node runs there), read and changed by the routes under the lock.
_taken: OrderedDict[str, list[bytes]] = OrderedDict()
_stash: dict[str, tuple[int, bytes]] = {}
_generations = itertools.count(1)


def current_prompt_id() -> str:
    """The id of the prompt the worker runs now (ComfyUI's progress registry carries it)."""
    from comfy_execution.progress import get_progress_state

    return get_progress_state().prompt_id


def keep_picture(prompt_id: str, png: bytes) -> None:
    """Keeps one PNG for ``prompt_id``; past `PROMPTS_KEPT` prompts the oldest one's pictures go."""
    with _lock:
        _taken.setdefault(prompt_id, []).append(png)
        _taken.move_to_end(prompt_id)
        while len(_taken) > PROMPTS_KEPT:
            _taken.popitem(last=False)


def take_picture(prompt_id: str) -> bytes | None:
    """Pops the oldest PNG of ``prompt_id``; None when it has none (never saved, or taken)."""
    with _lock:
        pictures = _taken.get(prompt_id)
        if not pictures:
            return None
        png = pictures.pop(0)
        if not pictures:
            del _taken[prompt_id]
        return png


def stash_input(key: str, data: bytes) -> None:
    """Keeps ``data`` under ``key``; a stash of the same key again replaces it."""
    with _lock:
        _stash[key] = (next(_generations), data)


def stashed_input(key: str) -> bytes:
    """The bytes under ``key``; raises `OnartNotStashed`."""
    with _lock:
        entry = _stash.get(key)
    if entry is None:
        raise OnartNotStashed(key)
    return entry[1]


def _stash_token(key: str) -> str:
    """Changes when what is under ``key`` changes, so the node never serves a stale picture."""
    with _lock:
        entry = _stash.get(key)
    return "absent" if entry is None else f"gen-{entry[0]}"


def forget(prompt_ids: Iterable[str], keys: Iterable[str]) -> None:
    """Drops the takes of ``prompt_ids`` and the stashed ``keys``."""
    with _lock:
        for prompt_id in prompt_ids:
            _taken.pop(prompt_id, None)
        for key in keys:
            _stash.pop(key, None)


def forget_all() -> None:
    """Drops every kept take and every stashed input."""
    with _lock:
        _taken.clear()
        _stash.clear()


async def take_route(request: web.Request) -> web.Response:
    """`POST /onart/take/<prompt_id>`: the prompt's oldest kept PNG, popped; 404 when none."""
    png = take_picture(request.match_info["prompt_id"])
    if png is None:
        return web.json_response({"error": "no picture"}, status=404)
    return web.Response(body=png, content_type="image/png", headers={"Cache-Control": "no-store"})


async def stash_route(request: web.Request) -> web.Response:
    """`POST /onart/stash?key=<name>`: a raw body kept under its key (400: bad key, no body)."""
    key = request.query.get("key", "")
    if not KEY_PATTERN.fullmatch(key):
        return web.json_response({"error": "the key is not a plain file name"}, status=400)
    data = await request.read()
    if not data:
        return web.json_response({"error": "empty body"}, status=400)
    stash_input(key, data)
    return web.json_response({"ok": True})


async def forget_route(request: web.Request) -> web.Response:
    """`POST /onart/forget-memory` with `{"promptIds": [...], "keys": [...]}` or `{"all": true}`.

    Drops the takes of the prompts and the stashed keys, or everything kept. Which keys go is the
    studio's rule (core's `forgetJob` leaves out every name a live job stages), as for the files of
    `input/`; `all` is for the session's end, when no job lives.
    """
    body = await request.json()
    if body.get("all") is True:
        forget_all()
        return web.json_response({"ok": True})
    prompt_ids = [item for item in body.get("promptIds", []) if isinstance(item, str)]
    keys = [item for item in body.get("keys", []) if isinstance(item, str)]
    forget(prompt_ids, keys)
    return web.json_response({"ok": True})


def register_session_routes(routes: web.RouteTableDef) -> None:
    """Adds the three routes to ComfyUI's route table, from the entry point (before the server)."""
    routes.post("/onart/take/{prompt_id}")(take_route)
    routes.post("/onart/stash")(stash_route)
    routes.post("/onart/forget-memory")(forget_route)


class OnartSaveMemory(io.ComfyNode):
    """Keeps the picture's PNG in memory under the running prompt; returns no `ui`."""

    @classmethod
    def define_schema(cls) -> io.Schema:
        return io.Schema(
            node_id="OnartSaveMemory",
            display_name="Onart Save Memory",
            category="onart",
            description="Keeps the PNG in memory, no metadata and no history; the studio takes it.",
            inputs=[io.Image.Input("images")],
            outputs=[],
            is_output_node=True,
            not_idempotent=True,
        )

    @classmethod
    def fingerprint_inputs(cls, **kwargs: Any) -> str:
        # A new value each prompt: a cached output node would save nothing for the next take.
        return uuid.uuid4().hex

    @classmethod
    def execute(cls, images: torch.Tensor) -> io.NodeOutput:
        prompt_id = current_prompt_id()
        for frame in images:
            keep_picture(prompt_id, encode_png(to_uint8(frame.cpu().numpy())))
        return io.NodeOutput()  # no `ui`: nothing for `/history` or `executed`


class OnartLoadMemory(io.ComfyNode):
    """Reads a stashed picture as `LoadImage` reads a file: IMAGE and MASK."""

    @classmethod
    def define_schema(cls) -> io.Schema:
        return io.Schema(
            node_id=LOAD_NODE,
            display_name="Onart Load Memory",
            category="onart",
            description="Returns a picture the studio stashed; OnartNotStashed when absent.",
            inputs=[io.String.Input("image")],
            outputs=[io.Image.Output(), io.Mask.Output()],
        )

    @classmethod
    def fingerprint_inputs(cls, image: str, **kwargs: Any) -> str:
        return _stash_token(image)

    @classmethod
    def execute(cls, image: str) -> io.NodeOutput:
        images, masks = decode_picture(stashed_input(image))
        return io.NodeOutput(torch.from_numpy(images), torch.from_numpy(masks))


SESSION_NODES: tuple[type[io.ComfyNode], ...] = (OnartSaveMemory, OnartLoadMemory)
