import numpy as np
from degrid import PERIOD, RADIUS, degrid, notch_mask


def peak_ratio(channel: np.ndarray, fy: int, fx: int) -> float:
    """FFT magnitude at ``(fy, fx)`` over the mean of its 7x7 neighbours: a peak's prominence."""
    spectrum = np.abs(np.fft.fft2(channel - channel.mean()))
    height, width = channel.shape
    neighbours = [
        spectrum[(fy + dy) % height, (fx + dx) % width]
        for dy in range(-3, 4)
        for dx in range(-3, 4)
        if (dy, dx) != (0, 0)
    ]
    return float(spectrum[fy % height, fx % width] / np.mean(neighbours))


def gridded(size: int = 256) -> tuple[np.ndarray, np.ndarray]:
    """A smooth RGB gradient (the clean frame) and the same with a faint 8 px grid on top."""
    yy, xx = np.mgrid[0:size, 0:size] / size
    base = np.stack([0.2 + 0.5 * xx, 0.3 + 0.4 * yy, 0.5 + 0.2 * xx * yy], axis=-1)
    grid = 0.02 * np.cos(2 * np.pi * np.arange(size) / PERIOD)
    return base, (base + grid[None, :, None] + grid[:, None, None]).astype(np.float32)


def test_mask_zeroes_grid_frequencies_and_keeps_dc() -> None:
    mask = notch_mask(256, 256)
    step = 256 // PERIOD
    assert mask[0, step] == 0.0 and mask[step, step] == 0.0 and mask[-step, 2 * step] == 0.0
    assert mask[0, 0] > 0.9


def test_mask_is_symmetric_and_within_zero_and_one() -> None:
    mask = notch_mask(96, 136)
    assert mask.min() >= 0.0 and mask.max() <= 1.0
    # a real picture's spectrum is conjugate-symmetric, so the mask must be too
    assert np.allclose(mask[1:, 1:], mask[1:, 1:][::-1, ::-1])


def test_mask_spares_everything_far_from_a_notch() -> None:
    mask = notch_mask(256, 256)
    step = 256 // PERIOD
    assert mask[step // 2, step // 2] > 0.999999
    assert mask[0, step // 2] > 0.999999


def test_a_larger_radius_cuts_a_wider_notch() -> None:
    step = 256 // PERIOD
    narrow, wide = notch_mask(256, 256, PERIOD, 1.0), notch_mask(256, 256, PERIOD, 6.0)
    assert wide[0, step + 4] < narrow[0, step + 4]


def test_degrid_removes_the_grid_and_keeps_the_rest() -> None:
    base, image = gridded()
    out = degrid(image)
    step = image.shape[1] // PERIOD
    assert peak_ratio(image.mean(axis=2), 0, step) > 20  # a clear 8 px peak
    assert peak_ratio(out.mean(axis=2), 0, step) < 1e-3  # notched out
    # the result is far closer to the clean frame than the input was
    assert np.abs(out - base).mean() < 0.3 * np.abs(image - base).mean()


def test_a_plain_image_comes_back_almost_unchanged() -> None:
    # one slow wave that wraps around the frame, so the FFT sees no seam at the border
    wave = 0.5 + 0.3 * np.sin(2 * np.pi * np.arange(256) / 256)
    smooth = np.broadcast_to(wave[None, :, None], (256, 256, 3)).astype(np.float32)
    assert np.abs(degrid(smooth) - smooth).max() < 0.01
    flat = np.full((64, 64, 3), 0.4, np.float32)
    # the notches' tails reach the zero frequency of a small frame by a fraction of a percent
    assert np.allclose(degrid(flat), flat, atol=0.02)


def test_degrid_shape_dtype_range_and_alpha() -> None:
    rgba = np.concatenate([gridded(128)[1], np.full((128, 128, 1), 0.25, np.float32)], axis=-1)
    out = degrid(rgba, PERIOD, RADIUS)
    assert out.shape == rgba.shape and out.dtype == np.float32
    assert out.min() >= 0.0 and out.max() <= 1.0
    assert np.array_equal(out[..., 3], rgba[..., 3])


def test_degrid_filters_a_frame_that_is_not_square() -> None:
    _, image = gridded(256)
    wide = image[:128]
    out = degrid(wide)
    assert out.shape == wide.shape
    assert peak_ratio(out.mean(axis=2), 0, 256 // PERIOD) < 1e-3


def test_degrid_leaves_tiny_frames_alone() -> None:
    tiny = np.random.default_rng(0).random((4, 6, 3), dtype=np.float32)
    assert np.array_equal(degrid(tiny), tiny)
