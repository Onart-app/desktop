"""onart_ops — the studio's own ComfyUI nodes: degrid, the cutouts (InSPyReNet and FeyNobg), the
held model parts (`memory.py`), the anonymous session's in-memory pictures
(`session.py`), the stop hook of a running sampler (`skip.py`, `skip_node.py`) and the
secret every request must carry (`guard.py`).

Loaded only by our engine: launch.py whitelists this folder by name. The maths lives in
degrid.py and cutout.py (numpy or torch only, unit-tested); this file and
memory.py are the ComfyUI glue. The transparent-background import stays lazy, so the engine starts
fast without it.
"""

import comfy.model_management as mm
import folder_paths
import numpy as np
import torch
from comfy_api.latest import ComfyExtension, io
from PIL import Image
from server import PromptServer

from .cutout import MODES, rgba_outputs, to_uint8_rgb
from .degrid import PERIOD, RADIUS, degrid
from .guard import install_guard, take_secret
from .memory import HELD_NODES, held_nobg, held_remover, register_routes
from .session import SESSION_NODES, register_session_routes
from .skip_node import SKIP_NODES, register_skip_routes
from .traces import register_trace_routes

# InSPyReNet's peak VRAM at its 1024 px base size, with headroom; ComfyUI unloads models
# until this much is free before the remover moves to the GPU.
CUTOUT_VRAM = 3 * 1024**3
# FeyNobg's peak at its 1024 px size is about 3.2 GB of torch's memory (weights included), with
# headroom.
NOBG_VRAM = 3584 * 1024**2


class OnartDegrid(io.ComfyNode):
    """FFT notch of the VAE latent grid, before an ESRGAN upscale."""

    @classmethod
    def define_schema(cls) -> io.Schema:
        return io.Schema(
            node_id="OnartDegrid",
            display_name="Onart Degrid",
            category="onart",
            description="Removes the faint 8 px latent grid of chained edits before upscaling.",
            inputs=[
                io.Image.Input("image"),
                io.Int.Input("period", default=PERIOD, min=2, max=64),
                io.Float.Input("radius", default=RADIUS, min=0.5, max=16.0, step=0.1),
            ],
            outputs=[io.Image.Output()],
        )

    @classmethod
    def execute(cls, image: torch.Tensor, period: int, radius: float) -> io.NodeOutput:
        frames = [degrid(frame.cpu().numpy(), period, radius) for frame in image]
        return io.NodeOutput(torch.from_numpy(np.stack(frames)))


class OnartCutout(io.ComfyNode):
    """InSPyReNet background removal: an RGBA image and its mask (alpha, 1 = subject)."""

    @classmethod
    def define_schema(cls) -> io.Schema:
        return io.Schema(
            node_id="OnartCutout",
            display_name="Onart Cutout",
            category="onart",
            description="transparent-background (InSPyReNet); never downloads weights.",
            inputs=[
                io.Image.Input("image"),
                io.Combo.Input("mode", options=list(MODES), default="base"),
            ],
            outputs=[io.Image.Output(display_name="rgba"), io.Mask.Output(display_name="mask")],
        )

    @classmethod
    def execute(cls, image: torch.Tensor, mode: str) -> io.NodeOutput:
        # The remover is a held part (memory.py): raises OnartNotLoaded until its part is loaded.
        remover = held_remover(mode)
        device = mm.get_torch_device()
        if device.type != "cpu":
            mm.free_memory(CUTOUT_VRAM, device)
        rgbas, masks = [], []
        try:
            # In the try: a move that fails halfway (out of memory) still sends the weights back.
            remover.device = str(device)
            remover.model.to(device)
            for frame in image:
                mm.throw_exception_if_processing_interrupted()
                pil = Image.fromarray(to_uint8_rgb(frame.cpu().numpy()))
                rgba, mask = rgba_outputs(np.asarray(remover.process(pil, type="rgba")))
                rgbas.append(rgba)
                masks.append(mask)
        finally:
            remover.model.to("cpu")  # weights rest in RAM; VRAM stays with the diffusion model
            remover.device = "cpu"
            mm.soft_empty_cache()
        return io.NodeOutput(torch.from_numpy(np.stack(rgbas)), torch.from_numpy(np.stack(masks)))


class OnartNobgCutout(io.ComfyNode):
    """FeyNobg background removal: an RGBA image and its mask (alpha, 1 = subject)."""

    @classmethod
    def define_schema(cls) -> io.Schema:
        return io.Schema(
            node_id="OnartNobgCutout",
            display_name="Onart Nobg Cutout",
            category="onart",
            description="A nobg BiRefNet model of a background_removal file; never downloads.",
            inputs=[
                io.Image.Input("image"),
                io.Combo.Input(
                    "model_name",
                    options=sorted(folder_paths.get_filename_list("background_removal")),
                ),
            ],
            outputs=[io.Image.Output(display_name="rgba"), io.Mask.Output(display_name="mask")],
        )

    @classmethod
    def execute(cls, image: torch.Tensor, model_name: str) -> io.NodeOutput:
        # The model is a held part (memory.py): raises OnartNotLoaded until its part is loaded.
        model = held_nobg(model_name)
        # lazy: transformers is slow to import
        from .nobg import matte
        from .nobg import rgba_outputs as nobg_rgba

        device = mm.get_torch_device()
        if device.type != "cpu":
            mm.free_memory(NOBG_VRAM, device)
        rgbas, masks = [], []
        try:
            # In the try: a move that fails halfway (out of memory) still sends the weights back.
            model.to(device)
            for frame in image:
                mm.throw_exception_if_processing_interrupted()
                one = frame.unsqueeze(0)
                rgba, mask = nobg_rgba(one, matte(model, one))
                rgbas.append(rgba[0])
                masks.append(mask[0])
        finally:
            model.to("cpu")  # weights rest in RAM; VRAM stays with the diffusion model
            mm.soft_empty_cache()
        return io.NodeOutput(torch.stack(rgbas), torch.stack(masks))


class OnartOpsExtension(ComfyExtension):
    """Registers the pack's nodes with ComfyUI (V3 node API)."""

    async def get_node_list(self) -> list[type[io.ComfyNode]]:
        return [
            OnartDegrid,
            OnartCutout,
            OnartNobgCutout,
            *HELD_NODES,
            *SESSION_NODES,
            *SKIP_NODES,
        ]


async def comfy_entrypoint() -> OnartOpsExtension:
    """Entry point ComfyUI's loader calls for a V3 node pack; adds our routes and the guard."""
    install_guard(PromptServer.instance.app, take_secret())
    register_routes(PromptServer.instance.routes)
    register_trace_routes(PromptServer.instance.routes)
    register_skip_routes(PromptServer.instance.routes)
    register_session_routes(PromptServer.instance.routes)
    return OnartOpsExtension()
