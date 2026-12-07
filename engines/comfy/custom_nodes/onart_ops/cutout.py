"""Pure helpers of OnartCutout (transparent-background / InSPyReNet), testable without torch.

The node must never download and never write on the system drive.
So the checkpoint is always passed explicitly (the package then skips its download and md5
check), TorchScript stays off (it would save a traced copy next to the checkpoint), and the
package's config home is moved off ``%USERPROFILE%``. Conversions match ComfyUI_essentials'
``ImageRemoveBackground+``, so masks agree with that node's.
"""

import os
import sys
import types
from collections.abc import Iterable, MutableMapping
from pathlib import Path, PureWindowsPath

import numpy as np

MODES = ("base", "fast", "base-nightly")
CONFIG_ENV = "TRANSPARENT_BACKGROUND_FILE_PATH"
DOWNLOADERS = ("gdown", "wget")  # transparent-background's checkpoint downloaders


class CheckpointNotFoundError(FileNotFoundError):
    """No InSPyReNet checkpoint for the requested mode in any searched folder."""


def checkpoint_name(mode: str) -> str:
    """File name transparent-background gives the checkpoint of ``mode`` (its config.yaml)."""
    if mode not in MODES:
        raise ValueError(f"unknown mode {mode!r}; expected one of: {', '.join(MODES)}")
    return f"ckpt_{mode.replace('-', '_')}.pth"


def find_checkpoint(mode: str, model_dirs: Iterable[str | os.PathLike[str]]) -> Path:
    """First ``ckpt_<mode>.pth`` in the background_removal model folders (the studio's roots).

    No other program's folder is read. Raises CheckpointNotFoundError naming every folder searched.
    """
    name = checkpoint_name(mode)
    searched = [Path(folder) for folder in model_dirs]
    for folder in searched:
        candidate = folder / name
        if candidate.is_file():
            return candidate
    raise CheckpointNotFoundError(
        f"InSPyReNet checkpoint {name} not found in: {'; '.join(map(str, searched))}. "
        "Put it into a background_removal model folder; OnartCutout never downloads."
    )


def _refuse_download(*args: object, **kwargs: object) -> None:
    raise RuntimeError("OnartCutout never downloads; pass a local checkpoint")


def stub_downloaders(modules: MutableMapping[str, types.ModuleType] | None = None) -> None:
    """Registers stand-ins for gdown and wget before transparent-background is imported.

    The package imports both at module level, but only uses them to download a missing
    checkpoint, which never happens here (the checkpoint is always explicit). gdown writes
    under ``~/.cache/gdown`` (on the system drive): Desktop's 6.1.0 already at import, the
    locked 6.4.2 on a download. With the stand-ins neither can run. A module already
    imported is left alone. The stand-ins raise on any download call.
    """
    table = sys.modules if modules is None else modules
    for name in DOWNLOADERS:
        if name not in table:
            stub = types.ModuleType(name, f"Onart stand-in for {name}: downloads refused")
            stub.download = _refuse_download
            table[name] = stub


def config_home(env_value: str | None, fallback: str, system_drive: str = "C:") -> str:
    """Folder the package may write ``.transparent-background/config.yaml`` under.

    The engine launcher sets the variable; ``fallback`` covers a ComfyUI started some
    other way. Refuses the system drive, where nothing of ours may be written.
    """
    home = env_value or fallback
    if PureWindowsPath(home).drive.upper() == system_drive.upper():
        raise RuntimeError(f"{CONFIG_ENV} resolves to {home} on {system_drive}; refusing to write")
    return home


def to_uint8_rgb(image: np.ndarray) -> np.ndarray:
    """``[H, W, C]`` float 0..1 → ``[H, W, 3]`` uint8, truncating like torchvision's ToPILImage."""
    return (np.clip(image[..., :3], 0.0, 1.0) * 255).astype(np.uint8)


def rgba_outputs(rgba: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """``[H, W, 4]`` uint8 from ``Remover.process(type="rgba")`` → (RGBA float, mask).

    The mask is the alpha channel (1 = subject), like ImageRemoveBackground+. ComfyUI core's
    JoinImageWithAlpha expects the inverse (its alpha = 1 - mask).
    """
    out = rgba.astype(np.float32) / 255.0
    return out, out[..., 3].copy()
