"""Held model parts (memory.py) on ComfyUI v0.44.2's patcher machinery, CPU only.

The stand-in loaders return real `ModelPatcher`s over a tiny module, so the private facts the design
rests on (`load_models_gpu`, `current_loaded_models`, `unload_model_and_clones`, weakrefs) are
ComfyUI's. The checkout is `ONART_COMFY_ROOT` (default: the engine home's `ComfyUI`); without one
the run fails at collection, never passes silently.
"""

import asyncio
import gc
import json
import os
import sys
import threading
import weakref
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

# ComfyUI's --cpu, set before model_management reads it: every device is the CPU (the GPU is busy).
comfy_args.cpu = True

import comfy.controlnet  # noqa: E402
import comfy.model_management as mm  # noqa: E402
import comfy.sd  # noqa: E402
import nodes  # noqa: E402
import onart_ops  # noqa: E402
import torch  # noqa: E402
from comfy.model_patcher import ModelPatcher  # noqa: E402
from comfy_api.latest import io  # noqa: E402
from onart_ops import memory  # noqa: E402

KEY = "diffusion:0123456789abcdef"
OTHER = "vae:fedcba9876543210"


def _patcher() -> ModelPatcher:
    cpu = torch.device("cpu")
    return ModelPatcher(torch.nn.Linear(4, 4), load_device=cpu, offload_device=cpu)


class FakeClassicLoader:
    """A classic ComfyUI loader: a class with a FUNCTION that returns a tuple."""

    FUNCTION = "load"

    def load(self, name: str) -> tuple[ModelPatcher]:
        return (_patcher(),)


class FakeV3Loader(io.ComfyNode):
    """A V3 loader: `execute` returns a NodeOutput."""

    @classmethod
    def define_schema(cls) -> io.Schema:
        return io.Schema(
            node_id="FakeV3Loader",
            category="test",
            inputs=[io.String.Input("name")],
            outputs=[io.Model.Output()],
        )

    @classmethod
    def execute(cls, name: str) -> io.NodeOutput:
        return io.NodeOutput(_patcher())


class FakeQueue:
    """The PromptQueue fields the free route writes: its mutex, its condition and its flags."""

    def __init__(self) -> None:
        self.mutex = threading.RLock()
        self.not_empty = threading.Condition(self.mutex)
        self.flags: dict[str, object] = {}


@pytest.fixture(autouse=True)
def fresh_engine_memory(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setitem(nodes.NODE_CLASS_MAPPINGS, "FakeClassicLoader", FakeClassicLoader)
    monkeypatch.setitem(nodes.NODE_CLASS_MAPPINGS, "FakeV3Loader", FakeV3Loader)
    memory._held.clear()
    mm.current_loaded_models.clear()
    yield
    memory._held.clear()
    mm.current_loaded_models.clear()


def _load(key: str, class_type: str = "FakeV3Loader") -> None:
    memory.OnartLoad.execute(
        key=key, class_type=class_type, inputs_json='{"name": "m.safetensors"}', place="vram"
    )


def test_a_held_part_is_the_object_its_loader_made() -> None:
    for class_type in ("FakeClassicLoader", "FakeV3Loader"):
        _load(KEY, class_type)
        model = memory.OnartHeld.execute(key=KEY).args[0]
        assert isinstance(model, ModelPatcher)
        assert any(loaded.model is model for loaded in mm.current_loaded_models)
        _load(KEY, class_type)  # a held part is not built again
        assert memory.OnartHeld.execute(key=KEY).args[0] is model
        memory._held.clear()
        mm.current_loaded_models.clear()


def test_a_part_that_is_not_held_is_refused() -> None:
    with pytest.raises(memory.OnartNotLoaded, match=KEY):
        memory.OnartHeld.execute(key=KEY)


def test_release_drops_the_part_and_the_free_route_resets_the_cache(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    queue = FakeQueue()
    monkeypatch.setattr(memory, "_prompt_queue", lambda: queue)
    _load(KEY)
    _load(OTHER)
    ref = weakref.ref(memory.OnartHeld.execute(key=KEY).args[0])
    token = memory.OnartHeld.fingerprint_inputs(key=KEY)
    memory.OnartRelease.execute(keys_json=json.dumps([KEY]))
    with pytest.raises(memory.OnartNotLoaded):
        memory.OnartHeld.execute(key=KEY)
    asyncio.run(memory.free_route(None))  # the request is not read
    assert queue.flags == {"unload_models": False, "free_memory": True}
    gc.collect()
    assert ref() is None
    assert len(mm.current_loaded_models) == 1
    assert memory.OnartHeld.execute(key=OTHER).args[0] is not None
    _load(KEY)  # a new object under the same key: the cached Held nodes must not serve the old one
    assert memory.OnartHeld.fingerprint_inputs(key=KEY) != token


def test_offload_takes_the_part_out_of_vram_and_keeps_it_held() -> None:
    _load(KEY)
    model = memory.OnartHeld.execute(key=KEY).args[0]
    memory.OnartOffload.execute(keys_json=json.dumps([KEY]))
    assert not any(loaded.model is model for loaded in mm.current_loaded_models)
    assert memory.OnartHeld.execute(key=KEY).args[0] is model


def test_a_load_under_way_tells_its_phase_and_how_far_it_has_got(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    seen: list[dict[str, object] | None] = []

    class ReadingLoader(FakeClassicLoader):
        def load(self, name: str) -> tuple[ModelPatcher]:
            seen.append(memory.snapshot().get("loading"))  # the file is being read
            return super().load(name)

    def moving(patchers: list[ModelPatcher]) -> None:
        seen.append(memory.snapshot().get("loading"))  # the weights are being moved

    monkeypatch.setitem(nodes.NODE_CLASS_MAPPINGS, "ReadingLoader", ReadingLoader)
    monkeypatch.setattr(mm, "load_models_gpu", moving)
    _load(KEY, "ReadingLoader")
    reading, moved = seen
    assert reading == {"key": KEY, "phase": "disk", "doneBytes": 0, "sizeBytes": 0}
    assert moved is not None
    assert (moved["key"], moved["phase"]) == (KEY, "vram")
    assert moved["sizeBytes"] > 0  # type: ignore[operator]
    assert "loading" not in memory.snapshot()  # cleared once the load is over


def test_the_snapshot_survives_an_entry_leaving_memory_while_it_reads() -> None:
    _load(KEY)
    leaving = mm.current_loaded_models[0]  # the part's own entry, unloaded while the route reads it
    part = memory.OnartHeld.execute(key=KEY).args[0]
    # a LoRA clone shares the module: a second entry for the same part, after `leaving`
    clone_entry = mm.LoadedModel(part.clone())
    clone_entry.real_model = weakref.ref(part.model)
    mm.current_loaded_models.append(clone_entry)
    # --cpu makes every entry a CPU one, which counts no VRAM; these two read as sitting on a GPU
    leaving.device = clone_entry.device = torch.device("cuda")

    def leave_memory() -> int:  # the worker unloads `leaving` while the route reads it
        mm.current_loaded_models[:] = [
            item for item in mm.current_loaded_models if item is not leaving
        ]
        leaving._model = lambda: None  # its patcher is gone: the weakref is dead, as on an unload
        return mm.LoadedModel.model_loaded_memory(leaving)  # the real read fails: model is None

    leaving.model_loaded_memory = leave_memory
    body = memory.snapshot()
    assert [row["key"] for row in body["held"]] == [KEY]
    # `leaving` reads as 0, and the entry after it is still counted: a loop over the live list
    # would skip that entry once `leaving` has left, and this figure would be 0.
    assert body["held"][0]["vramBytes"] > 0
    assert body["untracked"] == []


def test_a_part_on_the_cpu_counts_no_vram() -> None:
    _load(KEY)
    assert mm.current_loaded_models[0].device.type == "cpu"  # a CPU text encoder, as under --cpu
    row = memory.snapshot()["held"][0]
    assert row["sizeBytes"] > 0  # its weights are there, in RAM
    assert row["vramBytes"] == 0  # `model_loaded_memory` would say the full size: that is not VRAM


def test_a_part_on_a_gpu_counts_its_loaded_memory() -> None:
    _load(KEY)
    mm.current_loaded_models[0].device = torch.device("cuda")
    assert memory.snapshot()["held"][0]["vramBytes"] > 0


def test_an_untracked_entry_counts_vram_only_on_a_gpu() -> None:
    _load(KEY)
    part = memory.OnartHeld.execute(key=KEY).args[0]  # the entry holds it by a weakref
    memory._held.clear()  # the entry is now one no held part owns
    assert mm.current_loaded_models[0].model is part
    [row] = memory.snapshot()["untracked"]
    assert row["sizeBytes"] > 0
    assert row["vramBytes"] == 0  # a CPU entry: its weights are RAM
    mm.current_loaded_models[0].device = torch.device("cuda")
    assert memory.snapshot()["untracked"][0]["vramBytes"] > 0


class Weights:
    """A parameter stand-in: a size and the device it sits on."""

    def __init__(self, kind: str, count: int) -> None:
        self.device = torch.device(kind)
        self._count = count

    def numel(self) -> int:
        return self._count

    def element_size(self) -> int:
        return 2


class Remover:
    """The cut-out remover's module, with parameters on the given devices."""

    def __init__(self, *kinds: str) -> None:
        self.weights = [Weights(kind, 100) for kind in kinds]

    def parameters(self) -> list[Weights]:
        return self.weights

    def buffers(self) -> list[Weights]:
        return []


def _hold_remover(*kinds: str) -> None:
    remover = SimpleNamespace(model=Remover(*kinds))
    memory._held["cutout:0"] = memory.Held(
        key="cutout:0",
        class_type=memory.CUTOUT_CLASS,
        outputs=(remover,),
        patchers=(),
        generation=1,
    )


@pytest.mark.parametrize(
    ("kinds", "vram"),
    [(("cpu", "cpu"), 0), (("cuda", "cpu"), 200), (("xpu", "xpu"), 400), (("meta",), 0)],
)
def test_the_remover_counts_the_weights_on_any_accelerator(
    kinds: tuple[str, ...], vram: int
) -> None:
    _hold_remover(*kinds)
    row = memory.snapshot()["held"][0]
    assert row["sizeBytes"] == 200 * len(kinds)
    assert row["vramBytes"] == vram


def _use_device(monkeypatch: pytest.MonkeyPatch, kind: str) -> None:
    monkeypatch.setattr(mm, "get_torch_device", lambda: torch.device(kind))


def _report(monkeypatch: pytest.MonkeyPatch, backend: str, reserved: int, allocated: int) -> None:
    monkeypatch.setattr(getattr(torch, backend), "memory_reserved", lambda: reserved, raising=False)
    monkeypatch.setattr(
        getattr(torch, backend), "memory_allocated", lambda: allocated, raising=False
    )


@pytest.mark.parametrize("backend", ["cuda", "xpu"])
def test_the_allocator_figures_come_from_the_backend_of_the_engines_device(
    monkeypatch: pytest.MonkeyPatch, backend: str
) -> None:
    _use_device(monkeypatch, backend)  # ROCm builds answer as "cuda", Intel's as "xpu"
    _report(monkeypatch, backend, 3000, 2000)
    body = memory.snapshot()
    assert (body["reservedBytes"], body["allocatedBytes"]) == (3000, 2000)


def test_the_allocator_is_not_asked_on_the_cpu(monkeypatch: pytest.MonkeyPatch) -> None:
    def refuse() -> int:
        raise AssertionError("a CPU engine must not reach for a GPU runtime")

    for backend in ("cuda", "xpu"):
        monkeypatch.setattr(getattr(torch, backend), "memory_reserved", refuse, raising=False)
        monkeypatch.setattr(getattr(torch, backend), "memory_allocated", refuse, raising=False)
    _use_device(monkeypatch, "cpu")
    body = memory.snapshot()
    assert (body["reservedBytes"], body["allocatedBytes"]) == (0, 0)


def test_a_backend_that_fails_reads_zero(monkeypatch: pytest.MonkeyPatch) -> None:
    def broken() -> int:
        raise RuntimeError("Torch not compiled with CUDA enabled")

    _use_device(monkeypatch, "cuda")
    monkeypatch.setattr(torch.cuda, "memory_reserved", broken)
    monkeypatch.setattr(torch.cuda, "memory_allocated", broken)
    body = memory.snapshot()
    assert (body["reservedBytes"], body["allocatedBytes"]) == (0, 0)


class MovingRemover:
    """A remover whose first move to the device fails halfway, as an out-of-memory error does."""

    def __init__(self) -> None:
        self.moves: list[object] = []
        self.device = "cpu"
        self.model = self

    def to(self, device: object) -> None:
        self.moves.append(device)
        if len(self.moves) == 1:
            raise MemoryError("out of memory moving the remover")


def test_a_cutout_whose_move_to_the_device_fails_sends_its_weights_back() -> None:
    remover = MovingRemover()
    memory._held[memory.cutout_key("base")] = memory.Held(
        key=memory.cutout_key("base"),
        class_type=memory.CUTOUT_CLASS,
        outputs=(remover,),
        patchers=(),
        generation=1,
    )
    with pytest.raises(MemoryError):
        onart_ops.OnartCutout.execute(image=torch.zeros(1, 8, 8, 3), mode="base")
    assert remover.moves[-1] == "cpu"  # the `finally` ran, so nothing stays on a half-moved device
    assert remover.device == "cpu"


def test_the_keys_of_the_cutout_parts_are_the_ones_infra_makes() -> None:
    # the same literals and hashes as the studio's held-graph test pins for its side
    assert memory.cutout_key("base") == "cutout:4010287e569d8fdb"
    assert (
        memory.nobg_key("hf\\feyninc\\FeyNobg\\model.safetensors") == "cutout:0e944a16c0b026e9"
    )


def test_a_nobg_model_that_is_not_held_is_refused_never_built() -> None:
    with pytest.raises(memory.OnartNotLoaded):
        onart_ops.OnartNobgCutout.execute(
            image=torch.zeros(1, 8, 8, 3), model_name="x.safetensors"
        )


def _module() -> torch.nn.Module:
    return torch.nn.Linear(4, 4)  # 20 floats: 80 bytes


MODULE_BYTES = 80


class FakeHolders:
    """Loaders that return the engine's real holder classes over a tiny module."""

    FUNCTION = "load"

    def load(self, name: str) -> tuple[object, ...]:
        cpu = torch.device("cpu")
        made: dict[str, object] = {
            "control_net": comfy.controlnet.ControlNet(control_model=_module(), load_device=cpu),
            "t2i": comfy.controlnet.T2IAdapter(_module(), 64, 8, "nearest-exact", device=cpu),
            "control_lora": comfy.controlnet.ControlLora({"w": torch.zeros(5)}),
            "style": comfy.sd.StyleModel(_module()),
            "photomaker": _module(),
            "faces": SimpleNamespace(patchers={"detector": _patcher(), "landmarker": _patcher()}),
        }
        return (made[name],)


@pytest.fixture
def holders(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setitem(nodes.NODE_CLASS_MAPPINGS, "FakeHolders", FakeHolders)


def _hold(kind: str) -> dict[str, object]:
    memory.load_part(KEY, "FakeHolders", {"name": kind}, "vram")
    return memory.snapshot()["held"][0]


def test_a_controlnet_is_held_by_its_wrapped_patcher(holders: None) -> None:
    row = _hold("control_net")
    assert len(memory._held[KEY].patchers) == 1
    assert row["sizeBytes"] == MODULE_BYTES  # read from the patcher: a room is judged on it
    assert "rests" not in row
    assert memory.snapshot()["untracked"] == []  # the loaded entry is a held part's, not a re-read


def test_a_face_detector_is_held_by_the_patchers_of_its_dict(holders: None) -> None:
    row = _hold("faces")
    assert len(memory._held[KEY].patchers) == 2
    assert row["sizeBytes"] == 2 * MODULE_BYTES


@pytest.mark.parametrize(
    ("kind", "size"),
    [
        ("t2i", MODULE_BYTES),
        ("style", MODULE_BYTES),
        ("photomaker", MODULE_BYTES),
        ("control_lora", 20),
    ],
)
def test_a_part_with_no_patcher_rests_and_reads_the_size_of_what_it_holds(
    holders: None, kind: str, size: int
) -> None:
    row = _hold(kind)
    assert memory._held[KEY].patchers == ()
    assert (row["sizeBytes"], row["vramBytes"], row["rests"]) == (size, 0, True)


def test_a_part_with_no_patcher_can_be_offloaded_and_released(holders: None) -> None:
    _hold("style")
    memory.offload_part(KEY)  # nothing on the card to move: it stays held
    assert KEY in memory._held
    memory.release_part(KEY)
    assert KEY not in memory._held
    with pytest.raises(memory.OnartNotLoaded, match=KEY):
        memory.OnartHeld.execute(key=KEY)


class FourOutputs:
    """A loader with an output in each of four slots, as `unCLIPCheckpointLoader` has."""

    FUNCTION = "load"

    def load(self, name: str) -> tuple[object, ...]:
        return (_patcher(), "clip", "vae", "vision")


def test_one_held_node_serves_every_slot_of_a_part(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setitem(nodes.NODE_CLASS_MAPPINGS, "FourOutputs", FourOutputs)
    _load(KEY, "FourOutputs")
    outputs = memory.OnartHeld.execute(key=KEY).args
    assert outputs[1:] == ("clip", "vae", "vision")
    schema = memory.OnartHeld.define_schema()
    assert len(schema.outputs) == memory.HELD_SLOTS >= len(outputs)


class LatentLoader:
    """A loader of a MODEL whose module carries a latent format, as `BaseModel` does."""

    FUNCTION = "load"

    def load(self, name: str) -> tuple[ModelPatcher]:
        patcher = _patcher()
        formats = {
            "named": SimpleNamespace(
                taesd_decoder_name="taesdxl_decoder",
                latent_rgb_factors=[[0.1]],
                spacial_downscale_ratio=8,
            ),
            "bare": SimpleNamespace(
                taesd_decoder_name=None, latent_rgb_factors=None, spacial_downscale_ratio=32
            ),
        }
        if name in formats:
            patcher.model.latent_format = formats[name]
        return (patcher,)


@pytest.mark.parametrize(
    ("kind", "latent"),
    [
        ("named", {"decoder": "taesdxl_decoder", "rgb": True, "factor": 8}),
        ("bare", {"decoder": None, "rgb": False, "factor": 32}),
        ("none", None),
    ],
)
def test_a_held_model_reports_the_engines_own_preview_decoder(
    monkeypatch: pytest.MonkeyPatch, kind: str, latent: dict[str, object] | None
) -> None:
    monkeypatch.setitem(nodes.NODE_CLASS_MAPPINGS, "LatentLoader", LatentLoader)
    memory.load_part(KEY, "LatentLoader", {"name": kind}, "vram")
    row = memory.snapshot()["held"][0]
    assert row.get("latent") == latent


def test_every_held_node_is_registered() -> None:
    assert memory.OnartHeld in memory.HELD_NODES
