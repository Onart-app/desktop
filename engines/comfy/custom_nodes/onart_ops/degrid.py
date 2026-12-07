"""FFT notch filter that removes the faint grid a VAE leaves in a picture.

A VAE decodes 8 px cells, so chained edits leave a faint periodic pattern; an ESRGAN upscale
sharpens it into a visible crosshatch on smooth areas. The pattern lives at a few known
spatial frequencies: the multiples of ``N / period`` cycles per frame, on both axes. A small
Gaussian notch at each of them (the zero frequency, the picture's mean, is spared) removes
the pattern and blurs nothing else. Pure numpy, so it is testable without torch or ComfyUI.
"""

import numpy as np

PERIOD = 8
RADIUS = 2.5


def _notch_profiles(size: int, period: int, radius: float) -> list[np.ndarray]:
    """One Gaussian bump per grid harmonic along an axis of ``size`` bins, on its signed FFT grid.

    The 2D notch is a product of the two axes' bumps, so each harmonic costs one outer product.
    """
    bins = np.fft.fftfreq(size, d=1.0 / size)
    spacing = size // period
    half = period // 2
    return [np.exp(-((bins - k * spacing) ** 2) / (2 * radius**2)) for k in range(-half, half + 1)]


def notch_mask(height: int, width: int, period: int = PERIOD, radius: float = RADIUS) -> np.ndarray:
    """Multiplicative FFT mask (unshifted layout): 0 on the grid frequencies, about 1 elsewhere."""
    rows = _notch_profiles(height, period, radius)
    cols = _notch_profiles(width, period, radius)
    centre = period // 2
    mask = np.ones((height, width))
    for row_index, row in enumerate(rows):
        for col_index, col in enumerate(cols):
            if row_index == centre and col_index == centre:
                continue
            mask *= 1.0 - np.outer(row, col)
    return mask


def degrid(image: np.ndarray, period: int = PERIOD, radius: float = RADIUS) -> np.ndarray:
    """Notch the VAE grid out of an ``[H, W, C]`` float image in 0..1.

    Only the first three channels (RGB) are filtered; a fourth (alpha) passes through. Returns
    float32 clipped to 0..1. A frame smaller than one period is returned unchanged, since every
    notch would then sit on the zero frequency.
    """
    height, width = image.shape[:2]
    out = image.astype(np.float64)
    if height < period or width < period:
        return out.astype(np.float32)
    mask = notch_mask(height, width, period, radius)
    for channel in range(min(3, out.shape[2])):
        spectrum = np.fft.fft2(out[..., channel])
        out[..., channel] = np.fft.ifft2(spectrum * mask).real
    return np.clip(out, 0.0, 1.0).astype(np.float32)
