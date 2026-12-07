"""Pure picture codecs of the session nodes: numpy and PIL only.

`encode_png(to_uint8(frame))` is what `OnartSaveMemory` keeps: the pixels `SaveImage` writes,
rounded where it truncates (an RGBA frame, a cut-out's, keeps its alpha), in a PNG with no text
chunk, so no prompt graph rides in the picture (ComfyUI's `SaveImage` writes `prompt` and
`extra_pnginfo`).
`decode_picture` is what `OnartLoadMemory` returns, step for step as ComfyUI's `LoadImage`
reads a file (`nodes.py`, v0.44.2): frames of an animation in order (those of another size
dropped), EXIF transpose, RGB, the mask `1 - alpha` when the picture has an alpha band, else a
64 x 64 zero mask.
"""

import io

import numpy as np
from PIL import Image, ImageOps, ImageSequence

# `SaveImage`'s default compress level: the same size and speed as the files it replaces.
PNG_COMPRESS_LEVEL = 4
EMPTY_MASK_SIDE = 64


def to_uint8(image: np.ndarray) -> np.ndarray:
    """``[H, W, C]`` float 0..1 → ``[H, W, C]`` uint8, every channel kept, rounded.

    `SaveImage` truncates, and a level that went through float32 arithmetic (`JoinImageWithAlpha`
    makes `1 - (1 - a)` of an inpainted cut-out's alpha) can come back a hair under `k / 255`:
    truncated it is saved as `k - 1`, so a soft edge wears down a step on about a third of the
    levels at every pass. Rounding gives `k` back.
    """
    return np.rint(np.clip(255.0 * image, 0, 255)).astype(np.uint8)


def encode_png(pixels: np.ndarray) -> bytes:
    """``[H, W, 3]`` or ``[H, W, 4]`` uint8 → an RGB or RGBA PNG without metadata."""
    out = io.BytesIO()
    Image.fromarray(pixels).save(out, format="PNG", compress_level=PNG_COMPRESS_LEVEL)
    return out.getvalue()


def decode_picture(data: bytes) -> tuple[np.ndarray, np.ndarray]:
    """Picture bytes → (images ``[N, H, W, 3]``, masks ``[N, H, W]``, float32), as `LoadImage`.

    Raises ValueError when the bytes are not a picture or hold no frame.
    """
    images: list[np.ndarray] = []
    masks: list[np.ndarray] = []
    size: tuple[int, int] | None = None
    try:
        source = Image.open(io.BytesIO(data))
        for frame in ImageSequence.Iterator(source):
            frame = ImageOps.exif_transpose(frame)
            rgb = frame.convert("RGB")
            if size is None:
                size = rgb.size
            if rgb.size != size:
                continue
            images.append(np.asarray(rgb, dtype=np.float32) / 255.0)
            if "A" in frame.getbands():
                alpha = np.asarray(frame.getchannel("A"), dtype=np.float32) / 255.0
                masks.append(1.0 - alpha)
            else:
                masks.append(np.zeros((EMPTY_MASK_SIDE, EMPTY_MASK_SIDE), dtype=np.float32))
    except OSError as error:  # PIL's UnidentifiedImageError and a truncated file
        raise ValueError(f"not a picture: {error}") from error
    if not images:
        raise ValueError("the picture holds no frame")
    return np.stack(images), np.stack(masks)
