"""Fakes for the skip tests: sampler loops on scalar "latents" and fake sigmas, run through the
engine's real `WrapperExecutor` (`comfy/patcher_extension.py`, which imports nothing but typing).

The fake samplers keep the callback placement of ComfyUI v0.44.2's
`comfy/k_diffusion/sampling.py` and `comfy/extra_samplers/uni_pc.py`; the maths is arbitrary but
deterministic, so a test compares a skipped run to a full run of the same trajectory. The checkout
is `ONART_COMFY_ROOT` (default: the engine home's `ComfyUI`); without one the run fails at
collection, never passes silently.
"""

import importlib.util
import math
import os
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

PACK_DIR = Path(__file__).resolve().parents[1]
COMFY_ROOT = Path(os.environ.get("ONART_COMFY_ROOT") or PACK_DIR.parents[1] / "ComfyUI")
if not COMFY_ROOT.is_dir():
    pytest.fail(
        f"no ComfyUI checkout at {COMFY_ROOT}: set ONART_COMFY_ROOT to one", pytrace=False
    )

# Importing the engine's file must leave no __pycache__ in its folder.
sys.dont_write_bytecode = True
_spec = importlib.util.spec_from_file_location(
    "engine_patcher_extension", COMFY_ROOT / "comfy" / "patcher_extension.py"
)
patcher_extension = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(patcher_extension)


def sigmas_for(steps: int, top: float = 14.6) -> list[float]:
    """A fake schedule of `steps` steps: `steps + 1` falling sigmas ending at 0."""
    return [top * (1 - i / steps) ** 2 for i in range(steps)] + [0.0]


class EpsSampling:
    """`model_sampling.EPS`: noise scaled by sigma, the inverse the identity."""

    def noise_scaling(self, sigma, noise, latent_image, max_denoise=False):
        return noise * sigma + latent_image

    def inverse_noise_scaling(self, sigma, latent):
        return latent


class ConstSampling:
    """`model_sampling.CONST` (flow models): sigma blends the noise with the latent."""

    def noise_scaling(self, sigma, noise, latent_image, max_denoise=False):
        return sigma * noise + (1.0 - sigma) * latent_image

    def inverse_noise_scaling(self, sigma, latent):
        return latent / (1.0 - sigma)


class ImgToImgSampling(EpsSampling):
    """`model_sampling.IMG_TO_IMG`: a scaling whose inverse does not lead back to the latent."""

    def noise_scaling(self, sigma, noise, latent_image, max_denoise=False):
        return latent_image

    def inverse_noise_scaling(self, sigma, latent):
        return 1.0 - latent


class FakeModel:
    """The `KSamplerX0Inpaint` stand-in: counts evaluations and runs a hook before each one."""

    def __init__(self, on_eval=None, sampling=None):
        self.calls = 0
        self.on_eval = on_eval
        # `model_wrap.inner_model.model_sampling`, where `KSAMPLER.sample` reads the scaling
        self.inner_model = SimpleNamespace(model_sampling=sampling or EpsSampling())

    def __call__(self, x, sigma, **_):
        self.calls += 1
        if self.on_eval is not None:
            self.on_eval(self.calls)
        return x * 0.9 - sigma * 0.1 + 0.001 * self.calls


class TargetModel(FakeModel):
    """A model whose estimate sharpens with each call: the gap to one data point halves a call, so
    a finish that runs more calls ends nearer it than the step's own estimate."""

    TARGET = 3.0

    def __call__(self, x, sigma, **_):
        self.calls += 1
        if self.on_eval is not None:
            self.on_eval(self.calls)
        return self.TARGET + (x - self.TARGET) * 0.5**self.calls


def _info(x, i, sigmas, denoised):
    return {"x": x, "i": i, "sigma": sigmas[i], "sigma_hat": sigmas[i], "denoised": denoised}


def euler(model, x, sigmas, extra_args=None, callback=None, disable=None):  # sampling.py:190
    for i in range(len(sigmas) - 1):
        denoised = model(x, sigmas[i])
        d = (x - denoised) / sigmas[i] if sigmas[i] else 0.0
        if callback is not None:
            callback(_info(x, i, sigmas, denoised))
        x = x + d * (sigmas[i + 1] - sigmas[i])
    return x


def euler_ancestral(model, x, sigmas, extra_args=None, callback=None, disable=None):  # :216
    noise = iter(range(1, 10**6))
    for i in range(len(sigmas) - 1):
        denoised = model(x, sigmas[i])
        down = sigmas[i + 1] * 0.8
        up = math.sqrt(max(sigmas[i + 1] ** 2 - down**2, 0.0))
        if callback is not None:
            callback(_info(x, i, sigmas, denoised))
        d = (x - denoised) / sigmas[i] if sigmas[i] else 0.0
        x = x + d * (down - sigmas[i])
        if sigmas[i + 1] > 0:
            x = x + 0.01 * next(noise) * up
    return x


def heun(model, x, sigmas, extra_args=None, callback=None, disable=None):  # :269, two evals a step
    for i in range(len(sigmas) - 1):
        denoised = model(x, sigmas[i])
        d = (x - denoised) / sigmas[i] if sigmas[i] else 0.0
        if callback is not None:
            callback(_info(x, i, sigmas, denoised))
        dt = sigmas[i + 1] - sigmas[i]
        if sigmas[i + 1] == 0:
            x = x + d * dt
        else:
            x_2 = x + d * dt
            d_2 = (x_2 - model(x_2, sigmas[i + 1])) / sigmas[i + 1]
            x = x + (d + d_2) / 2 * dt
    return x


def dpmpp_2m(model, x, sigmas, extra_args=None, callback=None, disable=None):  # :864, multistep
    old = None
    for i in range(len(sigmas) - 1):
        denoised = model(x, sigmas[i])
        if callback is not None:
            callback(_info(x, i, sigmas, denoised))
        used = denoised if old is None or sigmas[i + 1] == 0 else 1.5 * denoised - 0.5 * old
        x = 0.5 * x + 0.5 * used
        old = denoised
    return x


def lcm(model, x, sigmas, extra_args=None, callback=None, disable=None):  # :1083, x = denoised
    for i in range(len(sigmas) - 1):
        denoised = model(x, sigmas[i])
        if callback is not None:
            callback(_info(x, i, sigmas, denoised))
        x = denoised
        if sigmas[i + 1] > 0:
            x = x + 0.01 * sigmas[i + 1]
    return x


def uni_pc(model, x, sigmas, extra_args=None, callback=None, disable=None):  # uni_pc.py:700
    """The callback comes AFTER the update, and carries no sigma key."""
    last = None
    for i in range(len(sigmas) - 1):
        x = x * 0.95
        last = model(x, sigmas[i])
        if callback is not None:
            callback({"x": x, "i": i, "denoised": last})
    return x


def dpm_adaptive(model, x, sigmas, extra_args=None, callback=None, disable=None):  # :683
    """`i` counts accepted and rejected steps, so it overruns the schedule."""
    for n in range(2 * (len(sigmas) - 1)):
        denoised = model(x, 1.0)
        if callback is not None:
            callback({"x": x, "i": n, "denoised": denoised, "error": 0.0})
        x = 0.95 * x
    return x


SAMPLERS = {
    "euler": euler,
    "euler_ancestral": euler_ancestral,
    "heun": heun,
    "dpmpp_2m": dpmpp_2m,
    "lcm": lcm,
    "uni_pc": uni_pc,
}


class FakeKSampler:
    """`KSAMPLER.sample` (`comfy/samplers.py:975`): the engine's k_callback around a sampler."""

    def __init__(self, sampler_function):
        self.sampler_function = sampler_function

    def sample(
        self,
        model_wrap,
        sigmas,
        extra_args,
        callback,
        noise,
        latent_image=None,
        denoise_mask=None,
        disable_pbar=False,
    ):
        total_steps = len(sigmas) - 1
        sampling = model_wrap.inner_model.model_sampling
        start = sampling.noise_scaling(sigmas[0], noise, latent_image, False)

        def k_callback(x):
            if callback is not None:
                callback(x["i"], x["denoised"], x["x"], total_steps)

        samples = self.sampler_function(
            model_wrap,
            start,
            sigmas,
            extra_args=extra_args,
            callback=k_callback,
            disable=disable_pbar,
        )
        return sampling.inverse_noise_scaling(sigmas[-1], samples)


def run_pass(
    sampler_function, sigmas, wrappers=(), callback=None, model=None, noise=1.0, denoise_mask=None
):
    """`CFGGuider.inner_sample` (`comfy/samplers.py:1228`): the sampler's call through the
    SAMPLER_SAMPLE wrappers, which go in as a model's options and are read back by the engine's own
    `get_all_wrappers`."""
    kind = patcher_extension.WrappersMP.SAMPLER_SAMPLE
    model_options: dict = {}
    for n, wrapper in enumerate(wrappers):
        patcher_extension.add_wrapper_with_key(
            kind, f"k{n}", wrapper, model_options, is_model_options=True
        )
    ksampler = FakeKSampler(sampler_function)
    executor = patcher_extension.WrapperExecutor.new_class_executor(
        ksampler.sample,
        ksampler,
        patcher_extension.get_all_wrappers(kind, model_options, is_model_options=True),
    )
    model = model if model is not None else FakeModel()
    args = (model, sigmas, {"model_options": model_options}, callback, noise)
    return executor.execute(*args, 0.0, denoise_mask, False)
