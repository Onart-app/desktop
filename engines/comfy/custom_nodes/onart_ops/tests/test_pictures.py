"""The session nodes' codecs (pictures.py): `LoadImage`'s reading, a PNG sans text."""

import io

import numpy as np
import pytest
from pictures import decode_picture, encode_png, to_uint8
from PIL import Image


def _bytes(image: Image.Image, **options: object) -> bytes:
    out = io.BytesIO()
    image.save(out, **options)
    return out.getvalue()


def test_a_saved_png_carries_no_text_chunk_and_reads_back() -> None:
    rgb = np.arange(4 * 6 * 3, dtype=np.uint8).reshape(4, 6, 3)
    png = encode_png(rgb)

    assert png.startswith(b"\x89PNG")
    for chunk in (b"tEXt", b"iTXt", b"zTXt"):
        assert chunk not in png
    images, masks = decode_picture(png)
    assert images.shape == (1, 4, 6, 3)
    assert np.array_equal((images[0] * 255).round().astype(np.uint8), rgb)
    assert masks.shape == (1, 64, 64)
    assert not masks.any()


def test_an_rgba_frame_keeps_its_alpha_as_save_image_does() -> None:
    frame = np.zeros((1, 2, 4), dtype=np.float32)
    frame[0, :, 3] = [0.0, 1.0]

    png = encode_png(to_uint8(frame))

    assert Image.open(io.BytesIO(png)).mode == "RGBA"
    _, masks = decode_picture(png)
    assert masks[0] == pytest.approx(np.array([[1.0, 0.0]]))


def test_every_alpha_level_survives_a_pass_through_the_mask_the_join_and_the_save() -> None:
    # `LoadImage`'s mask is 1 - alpha, `JoinImageWithAlpha` makes 1 - mask again in float32, and
    # the save keeps that as the alpha: a level that came back a hair under k/255 must not be saved
    # as k - 1 (truncation lost about 95 of the 256 levels per pass)
    levels = np.arange(256, dtype=np.uint8)
    rgba = np.zeros((1, 256, 4), dtype=np.uint8)
    rgba[..., 3] = levels
    _, masks = decode_picture(_bytes(Image.fromarray(rgba, "RGBA"), format="PNG"))

    joined = np.zeros((1, 256, 4), dtype=np.float32)
    joined[..., 3] = np.float32(1.0) - masks[0]
    saved = Image.open(io.BytesIO(encode_png(to_uint8(joined))))

    assert np.array_equal(np.asarray(saved.getchannel("A"))[0], levels)


def test_the_mask_is_one_minus_alpha() -> None:
    rgba = np.zeros((2, 2, 4), dtype=np.uint8)
    rgba[..., 3] = [[0, 255], [51, 255]]
    images, masks = decode_picture(_bytes(Image.fromarray(rgba, "RGBA"), format="PNG"))

    assert images.shape == (1, 2, 2, 3)
    assert masks[0] == pytest.approx(np.array([[1.0, 0.0], [0.8, 0.0]]))


def test_exif_orientation_is_applied() -> None:
    wide = Image.new("RGB", (4, 2), (255, 0, 0))
    exif = Image.Exif()
    exif[0x0112] = 6  # rotate 90° clockwise to show right
    images, _ = decode_picture(_bytes(wide, format="JPEG", exif=exif))

    assert images.shape[1:3] == (4, 2)  # H, W swapped


def test_an_animation_gives_one_image_and_mask_per_frame() -> None:
    first = Image.new("RGB", (3, 3), (255, 0, 0))
    second = Image.new("RGB", (3, 3), (0, 255, 0))
    images, masks = decode_picture(
        _bytes(first, format="PNG", save_all=True, append_images=[second])
    )

    assert images.shape == (2, 3, 3, 3)
    assert images[1, 0, 0] == pytest.approx([0.0, 1.0, 0.0])
    assert masks.shape[0] == 2


def test_bytes_that_are_not_a_picture_are_refused() -> None:
    with pytest.raises(ValueError, match="not a picture"):
        decode_picture(b"not a picture at all")
