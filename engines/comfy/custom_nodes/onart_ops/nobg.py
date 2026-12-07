"""FeyNobg's cut-out model for OnartNobgCutout: the BiRefNet class of nobg 0.3.2, ported.

Copyright 2026 Feyn (https://github.com/feyninc/nobg, ``nobg/birefnet/modeling_birefnet.py``)

Licensed under the Apache License, Version 2.0 (the "License"); you may not use this file except in
compliance with the License. You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software distributed under the License is
distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
implied. See the License for the specific language governing permissions and limitations under the
License.

Changes made for the studio: the decoder, the squeeze module and the deformable ASPP are the
library's; the library's hub mixin, loss, image processor and ``predict`` are left out; the Swin
backbone is transformers 5.0.0's own (the engine's version), whose parameter names differ from the
newer transformers the library was written against, so `engine_keys` renames the file's keys; the
config is read from the weights (`config_of`), never from a config file or the hub; the pre- and
post-processing are written in torch (`preprocess`, `postprocess`). The model is BiRefNet
(arXiv 2401.03407, MIT).

Pure torch and transformers: no node, no network. `OnartNobgCutout` (`__init__.py`) and the held
part (`memory.py`) are the glue.
"""

import math
import re
from dataclasses import dataclass, field
from typing import Any

import torch
import torch.nn.functional as F
from torch import nn
from torchvision.ops import deform_conv2d
from transformers import SwinConfig
from transformers.models.swin.modeling_swin import SwinBackbone

IMAGE_SIZE = 1024
IMAGENET_MEAN = (0.485, 0.456, 0.406)
IMAGENET_STD = (0.229, 0.224, 0.225)
# The width of the ASPP blocks and of the gradient branch, fixed in the architecture.
ASPP_CHANNELS = 256
GRADIENT_CHANNELS = 16


@dataclass
class BiRefNetConfig:
    """The shape of the model: what `config_of` reads from the weights."""

    image_size: int = IMAGE_SIZE
    patch_size: int = 4
    embed_dim: int = 192
    num_layers: int = 4
    depths: list[int] = field(default_factory=lambda: [2, 2, 18, 2])
    num_heads: list[int] = field(default_factory=lambda: [6, 12, 24, 48])
    window_size: int = 12
    mlp_ratio: float = 4.0
    dec_channels_inter: int = 64
    use_multi_scale_input: bool = True
    use_gradient_attention: bool = True
    use_image_patch_injection: bool = True

    def __post_init__(self) -> None:
        if len(self.depths) != self.num_layers:
            raise ValueError(
                f"depths has {len(self.depths)} entries but num_layers={self.num_layers}"
            )
        if len(self.num_heads) != self.num_layers:
            raise ValueError(
                f"num_heads has {len(self.num_heads)} entries but num_layers={self.num_layers}"
            )


class DeformableConv2d(nn.Module):
    def __init__(
        self,
        in_channels: int,
        out_channels: int,
        kernel_size: int = 3,
        stride: int = 1,
        padding: int = 1,
        bias: bool = False,
    ) -> None:
        super().__init__()
        ks = (kernel_size, kernel_size)
        self.stride = (stride, stride)
        self.padding = (padding, padding)
        self.offset_conv = nn.Conv2d(
            in_channels,
            2 * ks[0] * ks[1],
            kernel_size=ks,
            stride=stride,
            padding=padding,
            bias=True,
        )
        self.modulator_conv = nn.Conv2d(
            in_channels, ks[0] * ks[1], kernel_size=ks, stride=stride, padding=padding, bias=True
        )
        self.regular_conv = nn.Conv2d(
            in_channels, out_channels, kernel_size=ks, stride=stride, padding=padding, bias=bias
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        offset = self.offset_conv(x)
        modulator = 2.0 * torch.sigmoid(self.modulator_conv(x))
        return deform_conv2d(
            input=x,
            offset=offset,
            weight=self.regular_conv.weight,
            bias=self.regular_conv.bias,
            padding=self.padding,
            mask=modulator,
            stride=self.stride,
        )


class _ASPPModuleDeformable(nn.Module):
    def __init__(self, in_channels: int, planes: int, kernel_size: int, padding: int) -> None:
        super().__init__()
        self.atrous_conv = DeformableConv2d(
            in_channels, planes, kernel_size=kernel_size, stride=1, padding=padding, bias=False
        )
        self.bn = nn.BatchNorm2d(planes)
        self.relu = nn.ReLU(inplace=True)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.relu(self.bn(self.atrous_conv(x)))


class ASPPDeformable(nn.Module):
    def __init__(self, in_channels: int, out_channels: int | None = None) -> None:
        super().__init__()
        if out_channels is None:
            out_channels = in_channels
        parallel_block_sizes = [1, 3, 7]
        self.aspp1 = _ASPPModuleDeformable(in_channels, ASPP_CHANNELS, 1, padding=0)
        self.aspp_deforms = nn.ModuleList(
            [
                _ASPPModuleDeformable(in_channels, ASPP_CHANNELS, size, padding=size // 2)
                for size in parallel_block_sizes
            ]
        )
        self.global_avg_pool = nn.Sequential(
            nn.AdaptiveAvgPool2d((1, 1)),
            nn.Conv2d(in_channels, ASPP_CHANNELS, 1, stride=1, bias=False),
            nn.BatchNorm2d(ASPP_CHANNELS),
            nn.ReLU(inplace=True),
        )
        self.conv1 = nn.Conv2d(
            ASPP_CHANNELS * (2 + len(self.aspp_deforms)), out_channels, 1, bias=False
        )
        self.bn1 = nn.BatchNorm2d(out_channels)
        self.relu = nn.ReLU(inplace=True)
        self.dropout = nn.Dropout(0.5)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        x1 = self.aspp1(x)
        deformed = [aspp_deform(x) for aspp_deform in self.aspp_deforms]
        x5 = self.global_avg_pool(x)
        x5 = F.interpolate(x5, size=x1.shape[2:], mode="bilinear", align_corners=True)
        x = torch.cat((x1, *deformed, x5), dim=1)
        return self.dropout(self.relu(self.bn1(self.conv1(x))))


class BasicDecBlk(nn.Module):
    def __init__(
        self, in_channels: int = 64, out_channels: int = 64, inter_channels: int = 64
    ) -> None:
        super().__init__()
        self.conv_in = nn.Conv2d(in_channels, inter_channels, 3, 1, padding=1)
        self.relu_in = nn.ReLU(inplace=True)
        self.dec_att = ASPPDeformable(in_channels=inter_channels)
        self.conv_out = nn.Conv2d(inter_channels, out_channels, 3, 1, padding=1)
        self.bn_in = nn.BatchNorm2d(inter_channels)
        self.bn_out = nn.BatchNorm2d(out_channels)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        x = self.relu_in(self.bn_in(self.conv_in(x)))
        x = self.dec_att(x)
        return self.bn_out(self.conv_out(x))


class BasicLatBlk(nn.Module):
    def __init__(self, in_channels: int, out_channels: int) -> None:
        super().__init__()
        self.conv = nn.Conv2d(in_channels, out_channels, 1)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.conv(x)


class SimpleConvs(nn.Module):
    def __init__(self, in_channels: int, out_channels: int, inter_channels: int = 64) -> None:
        super().__init__()
        self.conv1 = nn.Conv2d(in_channels, inter_channels, 3, 1, 1)
        self.conv_out = nn.Conv2d(inter_channels, out_channels, 3, 1, 1)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.conv_out(self.conv1(x))


def image2patches(image: torch.Tensor, patch_ref: torch.Tensor) -> torch.Tensor:
    """The picture cut into a grid of patches, one channel group per cell, each as big as a cell of
    ``patch_ref``."""
    grid_h = image.shape[-2] // patch_ref.shape[-2]
    grid_w = image.shape[-1] // patch_ref.shape[-1]
    b, c, height, width = image.shape
    h = height // grid_h
    w = width // grid_w
    x = image.view(b, c, grid_h, h, grid_w, w)
    x = x.permute(0, 1, 2, 4, 3, 5).contiguous()
    return x.view(b, c * grid_h * grid_w, h, w)


class Decoder(nn.Module):
    """Generic BiRefNet decoder over `num_layers` stages.

    `channels` is deep-to-shallow: channels[0] is the (squeezed) deepest feature width, channels[-1]
    the shallowest. Stage i of the loop consumes channels[i] (+ optional image-patch injection) and
    produces channels[i+1], except the last stage which produces channels[-1] // 2.
    """

    def __init__(self, channels: list[int], config: BiRefNetConfig) -> None:
        super().__init__()
        inter = config.dec_channels_inter
        n = config.num_layers
        self.num_layers = n
        self.use_gradient_attention = config.use_gradient_attention
        self.use_image_patch_injection = config.use_image_patch_injection

        # Injection output widths: stages 0 and 1 use channels[0] // 8; stage j >= 2 uses
        # channels[j - 1] // 8; the final full-resolution injection uses channels[-1] // 8.
        ipt_out = [channels[0] // 8] + [channels[max(j - 1, 0)] // 8 for j in range(1, n)]
        ipt_out.append(channels[-1] // 8)

        if config.use_image_patch_injection:
            # image2patches gives 3 * grid^2 channels; the grid at stage j is
            # patch_size * 2**(n - 1 - j), and 1 at full resolution.
            ipt_in = [3 * (config.patch_size * 2 ** (n - 1 - j)) ** 2 for j in range(n)] + [3]
            self.ipt_blks = nn.ModuleList(
                [SimpleConvs(ipt_in[j], ipt_out[j], inter_channels=inter) for j in range(n + 1)]
            )

        dec_in = [channels[i] + ipt_out[i] for i in range(n)]
        dec_out = [channels[i + 1] for i in range(n - 1)] + [channels[-1] // 2]
        self.decoder_blocks = nn.ModuleList(
            [BasicDecBlk(dec_in[i], dec_out[i], inter) for i in range(n)]
        )
        self.lateral_blocks = nn.ModuleList(
            [BasicLatBlk(channels[i + 1], channels[i + 1]) for i in range(n - 1)]
        )
        self.conv_ms_spvn = nn.ModuleList(
            [nn.Conv2d(channels[i + 1], 1, 1, 1, 0) for i in range(n - 1)]
        )
        if config.use_gradient_attention:
            self.gdt_convs = nn.ModuleList(
                [
                    nn.Sequential(
                        nn.Conv2d(channels[i + 1], GRADIENT_CHANNELS, 3, 1, 1),
                        nn.BatchNorm2d(GRADIENT_CHANNELS),
                        nn.ReLU(inplace=True),
                    )
                    for i in range(n - 1)
                ]
            )
            self.gdt_convs_pred = nn.ModuleList(
                [nn.Sequential(nn.Conv2d(GRADIENT_CHANNELS, 1, 1, 1, 0)) for _ in range(n - 1)]
            )
            self.gdt_convs_attn = nn.ModuleList(
                [nn.Sequential(nn.Conv2d(GRADIENT_CHANNELS, 1, 1, 1, 0)) for _ in range(n - 1)]
            )
        self.conv_out1 = nn.Sequential(nn.Conv2d(channels[-1] // 2 + channels[-1] // 8, 1, 1, 1, 0))

    def _inject(
        self, image: torch.Tensor, p: torch.Tensor, block: nn.Module, size: Any
    ) -> torch.Tensor:
        patches = image2patches(image, patch_ref=p)
        patches = F.interpolate(patches, size=size, mode="bilinear", align_corners=True)
        return torch.cat((p, block(patches)), 1)

    def forward(self, features: list[torch.Tensor]) -> list[torch.Tensor]:
        image = features[0]
        feats = features[1:]  # shallow -> deep, length num_layers
        n = self.num_layers
        p = feats[-1]  # deepest (already squeezed)
        outs = []
        for i in range(n - 1):
            if self.use_image_patch_injection:
                p = self._inject(image, p, self.ipt_blks[i], p.shape[2:])
            p = self.decoder_blocks[i](p)
            if self.use_gradient_attention:
                gdt = self.gdt_convs[i](p)
                p = p * self.gdt_convs_attn[i](gdt).sigmoid()
            outs.append(self.conv_ms_spvn[i](p))
            skip = feats[n - 2 - i]
            p = F.interpolate(p, size=skip.shape[2:], mode="bilinear", align_corners=True)
            p = p + self.lateral_blocks[i](skip)
        if self.use_image_patch_injection:
            p = self._inject(image, p, self.ipt_blks[n - 1], p.shape[2:])
        p = self.decoder_blocks[n - 1](p)
        p = F.interpolate(p, size=image.shape[2:], mode="bilinear", align_corners=True)
        if self.use_image_patch_injection:
            p = self._inject(image, p, self.ipt_blks[n], image.shape[2:])
        outs.append(self.conv_out1(p))
        return outs


class BiRefNet(nn.Module):
    """Bilateral Reference Network for high-resolution dichotomous image segmentation."""

    def __init__(self, config: BiRefNetConfig) -> None:
        super().__init__()
        self.config = config
        swin_config = SwinConfig(
            image_size=config.image_size,
            patch_size=config.patch_size,
            embed_dim=config.embed_dim,
            depths=config.depths,
            num_heads=config.num_heads,
            window_size=config.window_size,
            mlp_ratio=config.mlp_ratio,
            drop_path_rate=0.0,
            out_features=[f"stage{i + 1}" for i in range(config.num_layers)],
        )
        self.bb = SwinBackbone(swin_config)

        base_channels = [config.embed_dim * (2**i) for i in range(config.num_layers)]
        channels = [c * 2 for c in base_channels] if config.use_multi_scale_input else base_channels
        # channels = [C1 .. Cn] shallow->deep; the decoder expects deep->shallow
        dec_channels = list(reversed(channels))
        # Squeeze module: the deepest feature with all shallower features downsampled and
        # concatenated onto it.
        squeeze_in = channels[-1] + sum(channels[:-1])
        self.squeeze_module = nn.Sequential(
            BasicDecBlk(squeeze_in, dec_channels[0], config.dec_channels_inter)
        )
        self.decoder = Decoder(dec_channels, config)

    def forward(self, pixel_values: torch.Tensor) -> torch.Tensor:
        """The matte's logits ``[B, 1, H, W]`` of a normalised picture ``[B, 3, H, W]``."""
        x = pixel_values
        feats = list(self.bb(x).feature_maps)
        if self.config.use_multi_scale_input:
            _, _, height, width = x.shape
            x_half = F.interpolate(
                x, size=(height // 2, width // 2), mode="bilinear", align_corners=True
            )
            feats_half = self.bb(x_half).feature_maps
            feats = [
                torch.cat(
                    [
                        f,
                        F.interpolate(fh, size=f.shape[2:], mode="bilinear", align_corners=True),
                    ],
                    dim=1,
                )
                for f, fh in zip(feats, feats_half, strict=True)
            ]
        # Context aggregation: all shallower features downsampled onto the deepest
        deepest = feats[-1]
        context = torch.cat(
            [
                F.interpolate(f, size=deepest.shape[2:], mode="bilinear", align_corners=True)
                for f in feats[:-1]
            ]
            + [deepest],
            dim=1,
        )
        feats[-1] = self.squeeze_module(context)
        return self.decoder([pixel_values, *feats])[-1]


# The weights' own key layout (the one nobg 0.3.2 writes) against transformers 5.0.0's Swin names.
BLOCK_NAMES = (
    (".attention.q_proj.", ".attention.self.query."),
    (".attention.k_proj.", ".attention.self.key."),
    (".attention.v_proj.", ".attention.self.value."),
    (".attention.o_proj.", ".attention.output.dense."),
    (
        ".attention.relative_position_bias.relative_position_bias_table",
        ".attention.self.relative_position_bias_table",
    ),
    (".mlp.fc1.", ".intermediate.dense."),
    (".mlp.fc2.", ".output.dense."),
)
UNUSED_PREFIX = "bb.swin.layernorm."
BACKBONE_PREFIXES = (
    ("bb.swin.embeddings.", "bb.embeddings."),
    ("bb.swin.encoder.", "bb.encoder."),
)


def engine_keys(state: dict[str, torch.Tensor]) -> dict[str, torch.Tensor]:
    """The weights' keys renamed to the names the engine's transformers gives the Swin backbone.

    The file also holds the classifier norm of the Swin model (``bb.swin.layernorm``), which the
    backbone never runs; it is left out.
    """
    renamed: dict[str, torch.Tensor] = {}
    for key, value in state.items():
        if key.startswith(UNUSED_PREFIX):
            continue
        for old, new in BACKBONE_PREFIXES:
            if key.startswith(old):
                key = new + key[len(old) :]
                for before, after in BLOCK_NAMES:
                    key = key.replace(before, after)
                break
        renamed[key] = value
    return renamed


def _shape(state: dict[str, torch.Tensor], key: str) -> tuple[int, ...]:
    if key not in state:
        raise ValueError(f"not a nobg BiRefNet file: no {key}")
    return tuple(state[key].shape)


def config_of(state: dict[str, torch.Tensor]) -> BiRefNetConfig:
    """The model's shape as the weights' names and shapes say it; ``ValueError`` for another."""
    embed = _shape(state, "bb.swin.embeddings.patch_embeddings.projection.weight")
    embed_dim, patch_size = embed[0], embed[2]
    block = re.compile(r"^bb\.swin\.encoder\.layers\.(\d+)\.blocks\.(\d+)\.")
    blocks: dict[int, set[int]] = {}
    for key in state:
        match = block.match(key)
        if match:
            blocks.setdefault(int(match[1]), set()).add(int(match[2]))
    num_layers = len(blocks)
    if num_layers == 0 or sorted(blocks) != list(range(num_layers)):
        raise ValueError("not a nobg BiRefNet file: no Swin layers")
    depths = [len(blocks[i]) for i in range(num_layers)]
    table = (
        "bb.swin.encoder.layers.{}.blocks.0.attention.relative_position_bias."
        "relative_position_bias_table"
    )
    tables = [_shape(state, table.format(i)) for i in range(num_layers)]
    span = math.isqrt(tables[0][0])
    if span * span != tables[0][0] or span % 2 == 0:
        raise ValueError("not a nobg BiRefNet file: the relative position table is no window")
    mlp_in = _shape(state, "bb.swin.encoder.layers.0.blocks.0.mlp.fc1.weight")
    squeeze = _shape(state, "squeeze_module.0.conv_in.weight")
    shallow_to_deep = sum(2**i for i in range(num_layers))
    return BiRefNetConfig(
        image_size=IMAGE_SIZE,
        patch_size=patch_size,
        embed_dim=embed_dim,
        num_layers=num_layers,
        depths=depths,
        num_heads=[shape[1] for shape in tables],
        window_size=(span + 1) // 2,
        mlp_ratio=mlp_in[0] / embed_dim,
        dec_channels_inter=squeeze[0],
        use_multi_scale_input=squeeze[1] == 2 * shallow_to_deep * embed_dim,
        use_gradient_attention="decoder.gdt_convs.0.0.weight" in state,
        use_image_patch_injection="decoder.ipt_blks.0.conv1.weight" in state,
    )


def build_model(state: dict[str, torch.Tensor]) -> BiRefNet:
    """The model of the weights, built on the CPU in evaluation mode, every key loaded.

    The window attention's index tables are constants of the architecture that the file does not
    keep; the model's own are taken. Any other key the file lacks or has too many is an error.
    """
    model = BiRefNet(config_of(state))
    weights = engine_keys(state)
    for key, value in model.state_dict().items():
        if key.endswith("relative_position_index") and key not in weights:
            weights[key] = value
    model.load_state_dict(weights, strict=True)
    return model.eval().requires_grad_(False)


def load_model(path: str) -> BiRefNet:
    """The model of a local ``model.safetensors``, on the CPU; nothing is read but that file."""
    from safetensors.torch import load_file

    return build_model(load_file(path, device="cpu"))


def preprocess(image: torch.Tensor, size: int = IMAGE_SIZE) -> torch.Tensor:
    """A ComfyUI image ``[B, H, W, C]`` (floats 0..1, the bytes over 255) as the model's input.

    Colour only (a fourth channel is dropped), bilinear to ``size`` square, then the ImageNet mean
    and deviation. Gives ``[B, 3, size, size]``.
    """
    x = image[..., :3].clamp(0.0, 1.0).permute(0, 3, 1, 2).float()
    x = F.interpolate(x, size=(size, size), mode="bilinear", align_corners=False, antialias=True)
    mean = torch.tensor(IMAGENET_MEAN, dtype=x.dtype, device=x.device).view(1, 3, 1, 1)
    std = torch.tensor(IMAGENET_STD, dtype=x.dtype, device=x.device).view(1, 3, 1, 1)
    return (x - mean) / std


def postprocess(logits: torch.Tensor, height: int, width: int) -> torch.Tensor:
    """The logits ``[B, 1, h, w]`` as mattes ``[B, height, width]``: sigmoid, then bilinear."""
    alpha = F.interpolate(
        logits.float().sigmoid(), size=(height, width), mode="bilinear", align_corners=False
    )
    return alpha[:, 0].clamp(0.0, 1.0)


@torch.no_grad()
def matte(model: BiRefNet, image: torch.Tensor) -> torch.Tensor:
    """The alpha ``[B, H, W]`` of ``image`` ``[B, H, W, C]`` at its size, run on the model's device.

    The result is on the CPU."""
    device = next(model.parameters()).device
    _, height, width, _ = image.shape
    logits = model(preprocess(image, model.config.image_size).to(device))
    return postprocess(logits, height, width).cpu()


def rgba_outputs(image: torch.Tensor, alpha: torch.Tensor) -> tuple[torch.Tensor, torch.Tensor]:
    """The source's colour with the matte as alpha ``[B, H, W, 4]``, and the matte as the mask."""
    return torch.cat([image[..., :3].cpu(), alpha.unsqueeze(-1)], dim=-1), alpha.clone()
