"""The session's in-memory pictures (session.py) on ComfyUI v0.44.2's own node API.

The checkout is `ONART_COMFY_ROOT` (default: the engine home's `ComfyUI`); without one the run
fails at collection, never passes silently. Routes are called with stand-in requests.
"""

import asyncio
import json
import os
import sys
from pathlib import Path
from typing import Any

import pytest

PACK_DIR = Path(__file__).resolve().parents[1]
COMFY_ROOT = Path(os.environ.get("ONART_COMFY_ROOT") or PACK_DIR.parents[1] / "ComfyUI")
if not COMFY_ROOT.is_dir():
    pytest.fail(
        f"no ComfyUI checkout at {COMFY_ROOT}: set ONART_COMFY_ROOT to one", pytrace=False
    )
sys.path[:0] = [str(COMFY_ROOT), str(PACK_DIR.parent)]

import torch  # noqa: E402
from onart_ops import session  # noqa: E402
from onart_ops.pictures import encode_png  # noqa: E402

PROMPT = "11111111-2222-3333-4444-555555555555"
STASHED = "0123456789abcdef.png"
OTHER = "fedcba9876543210.png"


class FakeRequest:
    """The slice of an aiohttp request the routes read."""

    def __init__(
        self, *, query: dict[str, str] | None = None, body: bytes = b"", **match: str
    ) -> None:
        self.query = query or {}
        self.match_info = match
        self._body = body

    async def read(self) -> bytes:
        return self._body

    async def json(self) -> Any:
        return json.loads(self._body)


@pytest.fixture(autouse=True)
def empty_memory(monkeypatch: pytest.MonkeyPatch) -> None:
    session._taken.clear()
    session._stash.clear()
    monkeypatch.setattr(session, "current_prompt_id", lambda: PROMPT)


def _png(value: int = 128) -> bytes:
    return encode_png(torch.full((3, 5, 3), value, dtype=torch.uint8).numpy())


def test_the_save_node_keeps_a_png_and_returns_no_ui() -> None:
    images = torch.full((1, 3, 5, 3), 0.5)

    output = session.OnartSaveMemory.execute(images=images)

    assert output.ui is None
    assert output.args == ()
    png = asyncio.run(session.take_route(FakeRequest(prompt_id=PROMPT))).body
    assert png.startswith(b"\x89PNG")
    assert b"tEXt" not in png
    assert session.OnartSaveMemory.define_schema().is_output_node is True


def test_a_take_pops_and_a_second_one_finds_nothing() -> None:
    session.keep_picture(PROMPT, b"first")
    session.keep_picture(PROMPT, b"second")

    taken = [session.take_picture(PROMPT) for _ in range(3)]

    assert taken == [b"first", b"second", None]
    assert asyncio.run(session.take_route(FakeRequest(prompt_id=PROMPT))).status == 404


def test_the_takes_are_bounded_and_the_oldest_prompt_goes() -> None:
    for number in range(session.PROMPTS_KEPT + 1):
        session.keep_picture(f"p{number}", b"x")

    assert session.take_picture("p0") is None
    assert session.take_picture("p1") == b"x"


def test_a_save_node_runs_again_for_the_same_inputs() -> None:
    first = session.OnartSaveMemory.fingerprint_inputs(images=None)
    assert first != session.OnartSaveMemory.fingerprint_inputs(images=None)


def test_the_stash_route_keeps_the_body_and_the_load_node_reads_it() -> None:
    answer = asyncio.run(session.stash_route(FakeRequest(query={"key": STASHED}, body=_png())))

    assert answer.status == 200
    output = session.OnartLoadMemory.execute(image=STASHED)
    image, mask = output.args
    assert image.shape == (1, 3, 5, 3)
    assert image.dtype == torch.float32
    assert float(image[0, 0, 0, 0]) == pytest.approx(128 / 255)
    assert mask.shape == (1, 64, 64)


@pytest.mark.parametrize("key", ["", "../x.png", "a/b.png", ".hidden", "a" * 200])
def test_the_stash_route_refuses_a_key_that_is_not_a_plain_name(key: str) -> None:
    answer = asyncio.run(session.stash_route(FakeRequest(query={"key": key}, body=b"x")))

    assert answer.status == 400
    assert session._stash == {}


def test_the_stash_route_refuses_an_empty_body() -> None:
    assert asyncio.run(session.stash_route(FakeRequest(query={"key": STASHED}))).status == 400


def test_the_load_node_names_an_input_that_was_not_stashed() -> None:
    with pytest.raises(session.OnartNotStashed, match=STASHED):
        session.OnartLoadMemory.execute(image=STASHED)


def test_the_load_node_cache_token_follows_the_stash() -> None:
    token = session.OnartLoadMemory.fingerprint_inputs(image=STASHED)
    assert token == "absent"
    session.stash_input(STASHED, _png())
    first = session.OnartLoadMemory.fingerprint_inputs(image=STASHED)
    session.stash_input(STASHED, _png(7))
    assert first not in (token, session.OnartLoadMemory.fingerprint_inputs(image=STASHED))


def test_forget_drops_the_prompts_takes_and_only_the_keys_it_is_given() -> None:
    session.keep_picture(PROMPT, b"png")
    session.stash_input(STASHED, b"a")
    session.stash_input(OTHER, b"b")
    body = json.dumps({"promptIds": [PROMPT], "keys": [STASHED]}).encode()

    answer = asyncio.run(session.forget_route(FakeRequest(body=body)))

    assert answer.status == 200
    assert session.take_picture(PROMPT) is None
    assert list(session._stash) == [OTHER]


def test_forget_all_drops_every_take_and_every_stash() -> None:
    session.keep_picture(PROMPT, b"png")
    session.keep_picture("other-prompt", b"png")
    session.stash_input(STASHED, b"a")
    session.stash_input(OTHER, b"b")

    answer = asyncio.run(session.forget_route(FakeRequest(body=b'{"all": true}')))

    assert answer.status == 200
    assert session._taken == {}
    assert session._stash == {}


def test_forget_takes_all_only_as_true() -> None:
    session.stash_input(STASHED, b"a")

    asyncio.run(session.forget_route(FakeRequest(body=b'{"all": "yes"}')))

    assert list(session._stash) == [STASHED]
