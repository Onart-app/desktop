"""Held model parts: the engine's own memory.

A model part (a diffusion model, a text encoder, a VAE, an upscaler, the cut-out remover) is loaded
once by `OnartLoad` and kept in `_held` under the key infra computes. The job graphs read it
through `OnartHeld`, which only looks it up: a part that is not held raises `OnartNotLoaded`,
so ComfyUI never reads a model file on its own. ComfyUI's cache may drop what it likes: nothing a
job reads lives only there.

Pinned to ComfyUI v0.44.2 with classic model loading: the studio starts it with
`--disable-dynamic-vram`, so a load puts real weights in VRAM or RAM,
`loaded_size` is exact and an offload moves them to RAM (under DynamicVRAM/aimdo a load measures 0
and an offload drops the weights back to the file). The private facts relied on are cited where
they are not obvious. Routes: `GET /onart/memory` (the snapshot infra reads) and
`POST /onart/free` (the cache reset after a release).
"""

import hashlib
import itertools
import json
import os
import threading
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

import comfy.model_management as mm
import folder_paths
import nodes
import torch
from aiohttp import web
from comfy.model_patcher import ModelPatcher
from comfy_api.latest import io

from .cutout import CONFIG_ENV, config_home, find_checkpoint, stub_downloaders

CUTOUT_CLASS = "OnartCutout"
NOBG_CLASS = "OnartNobgCutout"
PLACES = ("vram", "ram")


class OnartNotLoaded(RuntimeError):
    """A job asked for a model part that is not held; the message is the part's key."""


@dataclass(frozen=True)
class Held:
    """One held part: its loader's outputs, and the patchers among them (the cut-out has none).

    ``generation`` is unique per object for the life of the process: the Held nodes' cache token
    (`_held_token`) uses it, where `id()` could be reused by a new object at the same address.
    """

    key: str
    class_type: str
    outputs: tuple[Any, ...]
    patchers: tuple[ModelPatcher, ...]
    generation: int


_held: dict[str, Held] = {}
# The load under way: the part's key and its phase, "disk" while the loader reads the file into RAM
# and "vram" while the patchers move to the card. Set and cleared by `load_part`; `snapshot` reads
# how far the move has got from the held part itself.
_loading: dict[str, str] | None = None
# Written on the worker thread (nodes run there), read by the route under the lock.
_lock = threading.Lock()
_generations = itertools.count(1)


def _cutout_part_key(class_type: str, literal: dict[str, str]) -> str:
    """The key infra gives a cut-out part: ``cutout:`` + sha1 of the class name and the canonical
    JSON of the literal inputs, first 16 hex digits. Canonical: sorted keys, no spaces, non-ASCII
    kept (what JSON.stringify gives)."""
    canonical = json.dumps(literal, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    digest = hashlib.sha1((class_type + canonical).encode("utf-8")).hexdigest()
    return f"cutout:{digest[:16]}"


def cutout_key(mode: str) -> str:
    """The key infra gives the cut-out part of ``mode``: the same hash as every held loader.

    The job's `OnartCutout` has no key input, so it derives the key from its literal input as
    infra does.
    """
    return _cutout_part_key(CUTOUT_CLASS, {"mode": mode})


def nobg_key(model_name: str) -> str:
    """The key infra gives the `OnartNobgCutout` part of the file ``model_name`` (its input)."""
    return _cutout_part_key(NOBG_CLASS, {"model_name": model_name})


def held_outputs(key: str) -> tuple[Any, ...]:
    """The outputs held under ``key``; raises `OnartNotLoaded` if the part is not held."""
    with _lock:
        held = _held.get(key)
    if held is None:
        raise OnartNotLoaded(key)
    return held.outputs


def held_remover(mode: str) -> Any:
    """The cut-out remover of ``mode`` as held; `OnartCutout` reads it here, never builds one."""
    return held_outputs(cutout_key(mode))[0]


def held_nobg(model_name: str) -> Any:
    """The nobg model of ``model_name`` as held; `OnartNobgCutout` never builds one."""
    return held_outputs(nobg_key(model_name))[0]


def _held_token(key: str) -> str:
    """Changes when the object under ``key`` changes, so a Held node never serves a stale one."""
    with _lock:
        held = _held.get(key)
    return "absent" if held is None else f"gen-{held.generation}"


def _patchers_of(outputs: tuple[Any, ...]) -> tuple[ModelPatcher, ...]:
    """The model patchers among a loader's outputs, wherever the loader's class keeps them.

    A bare patcher (a MODEL, an optical-flow model), a ``.patcher`` (CLIP, VAE, CLIP vision, an
    upscaler), a ControlNet's ``.control_model_wrapped`` and the ``.patchers`` dict of a face
    detector.
    """
    found: list[ModelPatcher] = []
    for output in outputs:
        if isinstance(output, ModelPatcher):
            found.append(output)
        elif isinstance(getattr(output, "patcher", None), ModelPatcher):
            found.append(output.patcher)
        elif isinstance(getattr(output, "control_model_wrapped", None), ModelPatcher):
            found.append(output.control_model_wrapped)
        elif isinstance(getattr(output, "patchers", None), dict):
            found.extend(
                one for one in output.patchers.values() if isinstance(one, ModelPatcher)
            )
    return tuple(found)


def _build_remover(mode: str) -> Any:
    """The InSPyReNet remover of ``mode``, built on the CPU; it rests in RAM until it is used."""
    fallback = os.path.join(folder_paths.get_user_directory(), "onart")
    system_drive = os.environ.get("SystemDrive", "C:")
    os.environ[CONFIG_ENV] = config_home(os.environ.get(CONFIG_ENV), fallback, system_drive)
    checkpoint = find_checkpoint(mode, folder_paths.get_folder_paths("background_removal"))
    stub_downloaders()
    from transparent_background import Remover

    return Remover(mode=mode, jit=False, device="cpu", ckpt=str(checkpoint))


def _build_nobg(model_name: str) -> Any:
    """The nobg model of a background_removal file, built on the CPU from that file alone."""
    path = folder_paths.get_full_path("background_removal", model_name)
    if path is None:
        raise FileNotFoundError(f"{model_name} is not in a background_removal model folder")
    from .nobg import load_model

    return load_model(path)


def _build(class_type: str, inputs: dict[str, Any]) -> tuple[Any, ...]:
    """Runs the loader of ``class_type`` on its literal inputs; returns its outputs, in either form.

    A V3 node (`io.ComfyNode`) runs through its `execute`, unwrapping `NodeOutput`; a classic node
    through its `FUNCTION` on an instance. The two cut-outs are not ComfyUI loaders: one builds a
    remover, the other a nobg model.
    """
    if class_type == CUTOUT_CLASS:
        return (_build_remover(inputs["mode"]),)
    if class_type == NOBG_CLASS:
        return (_build_nobg(inputs["model_name"]),)
    node = nodes.NODE_CLASS_MAPPINGS.get(class_type)
    if node is None:
        raise ValueError(f"{class_type} is not a node of this engine")
    if issubclass(node, io.ComfyNode):
        result = node.execute(**inputs)
        return tuple(result.args) if isinstance(result, io.NodeOutput) else tuple(result)
    return tuple(getattr(node(), node.FUNCTION)(**inputs))


def load_part(key: str, class_type: str, inputs: dict[str, Any], place: str) -> None:
    """Holds one part: builds it once (the loader does not run again), then places it as asked.

    The build happens only for an absent key. A held part is not built again, but ``'vram'`` still
    moves it up: `load_models_gpu` moves only the patchers not on the GPU, so a part offloaded to
    RAM comes back, which is the load the room rule judges (`to: 'vram'`). ``'ram'``
    leaves a held part where it is. A part just built for ``'ram'`` is offloaded at once: ComfyUI
    picks the first device by its own rule (an encoder over 1 GB can be built on the card), so
    where the loader put it is not where it was asked to sit.
    """
    global _loading
    with _lock:
        held = _held.get(key)
        _loading = {"key": key, "phase": "disk" if held is None else "vram"}
    try:
        if held is None:
            outputs = _build(class_type, inputs)
            held = Held(
                key=key,
                class_type=class_type,
                outputs=outputs,
                patchers=_patchers_of(outputs),
                generation=next(_generations),
            )
            with _lock:
                _held[key] = held
            if place == "ram":
                offload_part(key)
        if place == "vram" and held.patchers:
            with _lock:
                _loading = {"key": key, "phase": "vram"}
            mm.load_models_gpu(list(held.patchers))
    finally:
        with _lock:
            _loading = None


def _same_module(loaded: Any, patcher: ModelPatcher) -> bool:
    """True when the LoadedModel ``loaded`` holds ``patcher``'s module (LoRA clones share it)."""
    return loaded.model is not None and loaded.model.model is patcher.model


def _loaded_for(patcher: ModelPatcher) -> Any:
    """The LoadedModel holding ``patcher``'s module (LoRA clones share the module), or None."""
    for loaded in mm.current_loaded_models:
        if _same_module(loaded, patcher):
            return loaded
    return None


def offload_part(key: str) -> None:
    """VRAM to RAM: the part's LoadedModels leave ComfyUI's list; the part stays held."""
    with _lock:
        held = _held.get(key)
    if held is None:
        return
    for patcher in held.patchers:
        loaded = _loaded_for(patcher)
        if loaded is None:
            continue
        loaded.model_unload()
        mm.current_loaded_models[:] = [
            item for item in mm.current_loaded_models if item is not loaded
        ]
    mm.soft_empty_cache()


def release_part(key: str) -> None:
    """Drops a part out of memory and out of `_held`; the cache reset that frees the rest follows.

    `unload_model_and_clones` unloads the patcher and its clones and keeps every other loaded model
    (`model_management.py:2175`). The cache reset is `POST /onart/free`, which infra posts next.
    """
    with _lock:
        held = _held.pop(key, None)
    if held is None:
        return
    for patcher in held.patchers:
        mm.unload_model_and_clones(patcher)


def _read(fn: Callable[..., Any], *args: Any, default: Any = 0) -> Any:
    """A figure read from an object the worker may be changing; a failed read gives ``default``."""
    try:
        return fn(*args)
    except Exception:
        return default


def _module_bytes(module: Any) -> int:
    return sum(t.numel() * t.element_size() for t in [*module.parameters(), *module.buffers()])


def _is_module(value: Any) -> bool:
    """Whether ``value`` has weights to count: a torch module or anything with ``parameters()``."""
    return callable(getattr(value, "parameters", None))


def _resting_bytes(output: Any) -> int:
    """The weights of a holder with no patcher: its module, or the tensors it keeps.

    A module output (PhotoMaker), the ``model`` of a style model or a cut-out remover, the
    ``t2i_model`` of a T2I adapter, or the tensors of a Control-LoRA's ``control_weights``.
    """
    if _is_module(output):
        return _module_bytes(output)
    for name in ("model", "t2i_model"):
        module = getattr(output, name, None)
        if _is_module(module):
            return _module_bytes(module)
    weights = getattr(output, "control_weights", None)
    if isinstance(weights, dict):
        return sum(
            t.numel() * t.element_size() for t in weights.values() if isinstance(t, torch.Tensor)
        )
    return 0


def _vram_bytes_of_module(module: Any) -> int:
    """The bytes of a module's parameters that sit on an accelerator, whichever the torch build is.

    A parameter is device memory when it is on neither the CPU nor the meta device: `is_cuda` would
    miss an Intel XPU build.
    """
    return sum(
        p.numel() * p.element_size()
        for p in module.parameters()
        if p.device.type not in ("cpu", "meta")
    )


# The torch backends that report an allocator: ROCm builds answer through `torch.cuda` as NVIDIA's
# do (ComfyUI reads them the same way), Intel's through `torch.xpu`. Any other device (the CPU,
# `--cpu`) has no VRAM to count.
ALLOCATOR_BACKENDS = ("cuda", "xpu")


def _allocator_bytes(counter: str) -> int:
    """What the engine device's torch allocator reports for ``counter``; 0 with no accelerator.

    ``counter`` is ``memory_reserved`` or ``memory_allocated``. The device is ComfyUI's own pick, so
    a CPU build or a `--cpu` engine never reaches for a CUDA runtime that is not there.
    """
    kind = mm.get_torch_device().type
    if kind not in ALLOCATOR_BACKENDS:
        return 0
    return int(getattr(getattr(torch, kind), counter)())


def _class_name(patcher: ModelPatcher) -> str:
    return type(patcher.model).__name__


def _file_of(patcher: ModelPatcher) -> str:
    """The file a patcher was loaded from, from `cached_patcher_init` (`sd.py:1704, 2265-2273`)."""
    init = patcher.cached_patcher_init
    if init is None:
        return ""
    first = init[1][0]
    if isinstance(first, list | tuple):
        first = first[0] if first else ""
    return str(first)


def _on_cpu(item: Any) -> bool:
    """Whether a LoadedModel runs on the CPU (a CPU text encoder): its weights are RAM, never VRAM.

    `load_models_gpu` counts 0 VRAM for such an entry by the same `is_device_cpu` check, while
    `model_loaded_memory` still reports the full size of what is loaded.
    """
    return bool(mm.is_device_cpu(item.device))


def _vram_of(item: Any) -> int:
    """The VRAM a LoadedModel holds: its loaded memory; none for a CPU entry (weights in RAM)."""
    if _read(_on_cpu, item, default=False):
        return 0
    return _read(item.model_loaded_memory)


def _latent_of(patchers: tuple[ModelPatcher, ...]) -> dict[str, Any] | None:
    """What the engine says of the latents a held diffusion model makes: its preview decoder's name.

    The first patcher whose module has a ``latent_format`` (a MODEL: a CLIP or a VAE patcher has
    none) gives ``decoder`` (``taesd_decoder_name``, None when the model has no small decoder),
    ``rgb`` (whether the format has the linear factors the plain preview maps through) and
    ``factor`` (the pixels one latent cell covers, ``spacial_downscale_ratio``). `get_previewer`
    reads the same three (`latent_preview.py`), so this is the engine's own answer, never a table
    of ours.
    """
    for patcher in patchers:
        latent_format = getattr(patcher.model, "latent_format", None)
        if latent_format is None:
            continue
        name = getattr(latent_format, "taesd_decoder_name", None)
        factor = getattr(latent_format, "spacial_downscale_ratio", 8)
        return {
            "decoder": name if isinstance(name, str) and name else None,
            "rgb": getattr(latent_format, "latent_rgb_factors", None) is not None,
            "factor": factor if isinstance(factor, int) and factor > 0 else 8,
        }
    return None


def _held_row(held: Held, loaded: list[Any]) -> dict[str, Any]:
    """One row of `held` in `GET /onart/memory`: what the part measures now."""
    row: dict[str, Any] = {
        "key": held.key,
        "class": held.class_type,
        "sizeBytes": 0,
        "vramBytes": 0,
    }
    # no patcher: it rests in RAM, sized by what it holds (a module is in VRAM only in its call)
    if not held.patchers:
        row["sizeBytes"] = sum(_read(_resting_bytes, output) for output in held.outputs)
        row["rests"] = True
        first = held.outputs[0]
        module = getattr(first, "model", None)
        if not _is_module(module):
            module = first  # a part that is the module itself (the nobg model)
        if _is_module(module):
            row["vramBytes"] = _read(_vram_bytes_of_module, module)
        return row
    for patcher in held.patchers:
        row["sizeBytes"] += _read(patcher.model_size)
        for item in loaded:
            if _read(_same_module, item, patcher, default=False):
                row["vramBytes"] += _vram_of(item)
    latent = _read(_latent_of, held.patchers, default=None)
    if latent is not None:
        row["latent"] = latent
    return row


def snapshot() -> dict[str, Any]:
    """What the engine holds and measures now: the body of `GET /onart/memory`.

    The worker changes `current_loaded_models` at any moment, so the list is copied first and every
    read is guarded. A LoadedModel that matches no held part is `untracked`: a re-read the held
    graph missed.
    """
    with _lock:
        held = list(_held.values())
        loading = None if _loading is None else dict(_loading)
    loaded = list(mm.current_loaded_models)
    held_modules = [patcher.model for item in held for patcher in item.patchers]
    untracked: list[dict[str, Any]] = []
    for item in loaded:
        patcher = _read(getattr, item, "model", None, default=None)
        if patcher is None or any(patcher.model is module for module in held_modules):
            continue
        untracked.append(
            {
                "class": _read(_class_name, patcher, default=""),
                "file": _read(_file_of, patcher, default=""),
                "sizeBytes": _read(patcher.model_size),
                "vramBytes": _vram_of(item),
            }
        )
    body: dict[str, Any] = {
        "held": [_held_row(item, loaded) for item in held],
        "untracked": untracked,
        "reservedBytes": _read(_allocator_bytes, "memory_reserved"),
        "allocatedBytes": _read(_allocator_bytes, "memory_allocated"),
    }
    if loading is not None:
        body["loading"] = _loading_row(loading, held)
    return body


def _loading_row(loading: dict[str, str], held: list[Held]) -> dict[str, Any]:
    """The load under way: its key and phase, and how many bytes of the part are on the card.

    The part is held only after the loader has read it, so in the "disk" phase there is nothing to
    count yet. While the patchers move, their parameters on an accelerator are the progress, read
    from the modules themselves (a move changes them at any moment, so every read is guarded).
    """
    row: dict[str, Any] = {
        "key": loading["key"],
        "phase": loading["phase"],
        "doneBytes": 0,
        "sizeBytes": 0,
    }
    part = next((item for item in held if item.key == loading["key"]), None)
    if part is not None:
        for patcher in part.patchers:
            row["sizeBytes"] += _read(patcher.model_size)
            row["doneBytes"] += _read(_vram_bytes_of_module, patcher.model)
    return row


def _prompt_queue() -> Any:
    from server import PromptServer

    return PromptServer.instance.prompt_queue


async def memory_route(request: web.Request) -> web.Response:
    """`GET /onart/memory`: `snapshot()` as JSON."""
    return web.json_response(snapshot())


async def free_route(request: web.Request) -> web.Response:
    """`POST /onart/free`: the cache reset after a release, the other held parts kept.

    ComfyUI's own `/free` stores `unload_models` only when it is truthy (`server.py:1297-1302`), so
    the worker's `flags.get("unload_models", free_memory)` (`main.py:419`) falls back to true and
    unloads every held part. Here `unload_models` is set to False and `free_memory` to True in one
    step, so the worker resets its cache (`main.py:424-426`) and unloads nothing.
    """
    queue = _prompt_queue()
    # Both flags in one critical section (ComfyUI's set_flag takes the same mutex per call): the
    # worker's get_flags (main.py:369-419) sees both or neither, never unload_models alone.
    with queue.mutex:
        queue.flags.update(unload_models=False, free_memory=True)
        queue.not_empty.notify()
    return web.json_response({"ok": True})


def register_routes(routes: web.RouteTableDef) -> None:
    """Adds the two routes to ComfyUI's route table, from the entry point (before the server)."""
    routes.get("/onart/memory")(memory_route)
    routes.post("/onart/free")(free_route)


class OnartLoad(io.ComfyNode):
    """Holds one model part: builds it once from its loader's class and literal inputs."""

    @classmethod
    def define_schema(cls) -> io.Schema:
        return io.Schema(
            node_id="OnartLoad",
            display_name="Onart Load",
            category="onart",
            description="Loads a model part into VRAM or RAM and holds it; never read again.",
            inputs=[
                io.String.Input("key"),
                io.String.Input("class_type"),
                io.String.Input("inputs_json"),
                io.Combo.Input("place", options=list(PLACES), default="vram"),
            ],
            outputs=[],
            is_output_node=True,
            not_idempotent=True,
        )

    @classmethod
    def fingerprint_inputs(cls, **kwargs: Any) -> str:
        # A new value each prompt: the executor's cache must not skip a load of an offloaded part.
        return uuid.uuid4().hex

    @classmethod
    def execute(cls, key: str, class_type: str, inputs_json: str, place: str) -> io.NodeOutput:
        load_part(key, class_type, json.loads(inputs_json), place)
        return io.NodeOutput()


class OnartOffload(io.ComfyNode):
    """VRAM to RAM for the listed parts; they stay held."""

    @classmethod
    def define_schema(cls) -> io.Schema:
        return io.Schema(
            node_id="OnartOffload",
            display_name="Onart Offload",
            category="onart",
            description="Moves held model parts out of VRAM into RAM; they stay held.",
            inputs=[io.String.Input("keys_json")],
            outputs=[],
            is_output_node=True,
            not_idempotent=True,
        )

    @classmethod
    def fingerprint_inputs(cls, **kwargs: Any) -> str:
        return uuid.uuid4().hex

    @classmethod
    def execute(cls, keys_json: str) -> io.NodeOutput:
        for key in json.loads(keys_json):
            offload_part(key)
        return io.NodeOutput()


class OnartRelease(io.ComfyNode):
    """Drops the listed parts out of memory and the held set; infra then posts the free route."""

    @classmethod
    def define_schema(cls) -> io.Schema:
        return io.Schema(
            node_id="OnartRelease",
            display_name="Onart Release",
            category="onart",
            description="Releases held model parts; the next cache reset frees their memory.",
            inputs=[io.String.Input("keys_json")],
            outputs=[],
            is_output_node=True,
            not_idempotent=True,
        )

    @classmethod
    def fingerprint_inputs(cls, **kwargs: Any) -> str:
        return uuid.uuid4().hex

    @classmethod
    def execute(cls, keys_json: str) -> io.NodeOutput:
        for key in json.loads(keys_json):
            release_part(key)
        return io.NodeOutput()


# The most outputs any loader of the node list has (`unCLIPCheckpointLoader`: 4): a part's outputs
# fill the slots in its loader's order, so one lookup serves every loader. The pinned node list
# carries the number to the studio, whose table test checks every held loader against it.
HELD_SLOTS = 8


class OnartHeld(io.ComfyNode):
    """The outputs held under ``key``, in their loader's order, or OnartNotLoaded.

    The outputs are of type ``*``: ComfyUI reads a link's type from the node's ``RETURN_TYPES`` and
    passes ``*`` to any input (`execution.py:950`, `validation.py:217`), so one node stands for
    every held loader. A wrong link is caught by `checkGraph`, on the graph as the adapter wrote it.
    """

    @classmethod
    def define_schema(cls) -> io.Schema:
        return io.Schema(
            node_id="OnartHeld",
            display_name="Onart Held",
            category="onart",
            description="A part held by OnartLoad; raises OnartNotLoaded when it is not.",
            inputs=[io.String.Input("key")],
            outputs=[io.AnyType.Output(id=f"part_{slot}") for slot in range(HELD_SLOTS)],
        )

    @classmethod
    def fingerprint_inputs(cls, key: str, **kwargs: Any) -> str:
        return _held_token(key)

    @classmethod
    def execute(cls, key: str) -> io.NodeOutput:
        return io.NodeOutput(*held_outputs(key))


HELD_NODES: tuple[type[io.ComfyNode], ...] = (
    OnartLoad,
    OnartOffload,
    OnartRelease,
    OnartHeld,
)
