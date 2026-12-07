"""nobg.py: the model read from a state dict alone, a tiny forward pass, pre- and post-process."""

import dataclasses

import nobg
import pytest
import torch
from nobg import BACKBONE_PREFIXES, BLOCK_NAMES, BiRefNet, BiRefNetConfig

TINY = BiRefNetConfig(
    image_size=256,
    patch_size=4,
    embed_dim=8,
    num_layers=4,
    depths=[1, 1, 2, 1],
    num_heads=[1, 2, 4, 8],
    window_size=4,
    mlp_ratio=4.0,
    dec_channels_inter=8,
)


def file_layout(model: BiRefNet) -> dict[str, torch.Tensor]:
    """A model's weights under the names the released file has: the newer transformers' Swin
    names, the unused classifier norm, and no window index tables."""
    state: dict[str, torch.Tensor] = {}
    for key, value in model.state_dict().items():
        if key.endswith("relative_position_index"):
            continue
        for new, old in BACKBONE_PREFIXES:
            if key.startswith(old):
                key = new + key[len(old) :]
                for before, after in BLOCK_NAMES:
                    key = key.replace(after, before)
                break
        state[key] = value.clone()
    last = TINY.embed_dim * 2 ** (TINY.num_layers - 1)
    state["bb.swin.layernorm.weight"] = torch.ones(last)
    state["bb.swin.layernorm.bias"] = torch.zeros(last)
    return state


@pytest.fixture(scope="module")
def tiny_state() -> dict[str, torch.Tensor]:
    torch.manual_seed(0)
    return file_layout(BiRefNet(TINY))


def test_the_config_is_read_from_the_names_and_shapes_of_the_weights(
    tiny_state: dict[str, torch.Tensor],
) -> None:
    assert nobg.config_of(tiny_state) == dataclasses.replace(TINY, image_size=nobg.IMAGE_SIZE)


def test_the_config_follows_what_the_weights_do_not_have() -> None:
    torch.manual_seed(0)
    off = {
        "use_multi_scale_input": False,
        "use_gradient_attention": False,
        "use_image_patch_injection": False,
    }
    read = nobg.config_of(file_layout(BiRefNet(dataclasses.replace(TINY, **off))))
    assert dataclasses.asdict(read) | off == dataclasses.asdict(read)


def test_a_file_that_is_no_nobg_model_is_refused() -> None:
    with pytest.raises(ValueError, match="not a nobg BiRefNet file"):
        nobg.config_of({"model.weight": torch.zeros(1)})


def test_a_missing_or_an_extra_weight_fails_the_load(tiny_state: dict[str, torch.Tensor]) -> None:
    dropped = "squeeze_module.0.bn_in.bias"
    short = {key: value for key, value in tiny_state.items() if key != dropped}
    with pytest.raises(RuntimeError):
        nobg.build_model(short)
    with pytest.raises(RuntimeError):
        nobg.build_model({**tiny_state, "decoder.extra.weight": torch.zeros(1)})


def test_a_tiny_model_gives_an_alpha_at_the_size_of_the_source(
    tiny_state: dict[str, torch.Tensor],
) -> None:
    model = nobg.build_model(tiny_state)
    model.config = dataclasses.replace(model.config, image_size=TINY.image_size)
    assert not model.training
    source = torch.rand(2, 20, 30, 4)  # a wide frame with a fourth channel, two of them
    alpha = nobg.matte(model, source)
    assert alpha.shape == (2, 20, 30)
    assert float(alpha.min()) >= 0.0
    assert float(alpha.max()) <= 1.0
    rgba, mask = nobg.rgba_outputs(source, alpha)
    assert rgba.shape == (2, 20, 30, 4)
    assert torch.equal(rgba[..., :3], source[..., :3])  # the source's own pixels
    assert torch.equal(rgba[..., 3], alpha)  # with the predicted alpha
    assert torch.equal(mask, alpha)


def test_the_loaded_weights_are_the_files(tiny_state: dict[str, torch.Tensor]) -> None:
    model = nobg.build_model(tiny_state)
    loaded = model.state_dict()["squeeze_module.0.conv_in.weight"]
    assert torch.equal(loaded, tiny_state["squeeze_module.0.conv_in.weight"])
    block = "encoder.layers.0.blocks.0.attention"
    names = (("self.query", "q_proj"), ("self.key", "k_proj"), ("self.value", "v_proj"))
    for ours, theirs in names:
        loaded = model.state_dict()[f"bb.{block}.{ours}.weight"]
        assert torch.equal(loaded, tiny_state[f"bb.swin.{block}.{theirs}.weight"])


def test_preprocessing_makes_a_normalised_square() -> None:
    white = torch.ones(1, 10, 40, 3)
    out = nobg.preprocess(white, 64)
    assert out.shape == (1, 3, 64, 64)
    pairs = zip(nobg.IMAGENET_MEAN, nobg.IMAGENET_STD, strict=True)
    expected = torch.tensor([(1 - mean) / std for mean, std in pairs])
    assert torch.allclose(out[0, :, 5, 5], expected)
    assert nobg.preprocess(torch.rand(2, 7, 9, 4)).shape == (2, 3, nobg.IMAGE_SIZE, nobg.IMAGE_SIZE)


def test_postprocessing_is_a_sigmoid_at_the_size_of_the_source() -> None:
    logits = torch.zeros(1, 1, 16, 16)
    logits[..., :8] = 50.0
    logits[..., 8:] = -50.0
    alpha = nobg.postprocess(logits, 33, 47)
    assert alpha.shape == (1, 33, 47)
    assert float(alpha[0, 16, 0]) == pytest.approx(1.0)
    assert float(alpha[0, 16, 46]) == pytest.approx(0.0)
    assert float(alpha.min()) >= 0.0
    assert float(alpha.max()) <= 1.0
