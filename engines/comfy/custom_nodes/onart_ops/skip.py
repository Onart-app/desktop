"""Skip the remaining steps of a running sampler pass and finish from the steps done so far.

Pure module, no ComfyUI import: `skip_node.py` (the glue) injects what it needs, so the unit tests
run on fakes with no model, GPU or network.

The mechanism, in one paragraph. A model node of ours puts `make_sampler_wrapper` on the MODEL it
passes on (`ModelPatcher.add_wrapper_with_key(WrappersMP.SAMPLER_SAMPLE, KEY, wrapper)`). Every
sampler path (KSampler, KSamplerAdvanced, SamplerCustom, SamplerCustomAdvanced) runs
`sampler.sample` through the wrappers (`comfy/samplers.py` `CFGGuider.inner_sample`); ours swaps the
step callback for one that, after the engine's own callback (progress, preview, `x0_output`),
raises `SkipSampling(x0, ...)` when a skip was asked for this prompt. The wrapper catches it around
`executor(...)` and finishes the pass sharp: `finish_pass` runs the rest of the schedule, thinned
to at most three steps by `finish_sigmas`, from the step's latent through the same executor, and
returns that output; the step's own x0 (the denoised prediction just made) is the fallback when
the finish cannot run or fails. The graph goes on to VAEDecode and the save.
"""

from __future__ import annotations

import logging
import threading
from collections import OrderedDict
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

log = logging.getLogger("onart_ops.skip")

# The key under which the wrapper sits in `ModelPatcher.wrappers`; one per model, a clone copies it.
KEY = "onart_skip"

FINISH_STEPS = 3  # most steps the finish of a skip runs: the sharp end of «two or three»
# The finish's re-entry compares the latent after the noise scaling with the step's own latent;
# a relative gap above this (bf16 rounds a latent by about 4e-3) is a scaling it cannot re-enter.
REENTRY_TOLERANCE = 2e-2

# Typed reasons of a refusal; the studio maps each to a word. Order of the checks in `request`.
NOT_RUNNING = "not_running"  # the prompt is not the engine's running one (queued, done, unknown)
NOT_SAMPLING = "not_sampling"  # running, but no sampler pass of it is active (before, between)
LAST_STEP = "last_step"  # the step in flight is the last one: finishing is no later than skipping
TOO_EARLY = "too_early"  # no step has finished yet (step 0): nothing to finish from
REASONS = (NOT_RUNNING, NOT_SAMPLING, LAST_STEP, TOO_EARLY)

# What a finished pass says of itself.
COMPLETED = "completed"  # ran to its last step (a skip asked too late is never half-applied)
SKIPPED = "skipped"
FAILED = "failed"  # an error or the engine's own interrupt ended it; the flag dies with it

KEEP_OUTCOMES = 8  # prompts whose outcome stays readable after they end; bounded


class SkipSampling(BaseException):
    """Raised by the wrapper's callback to unwind the sampler at a step boundary.

    A BaseException, like the engine's `InterruptProcessingException`, so a sampler's or a node's
    `except Exception` never swallows it; and not that class, so the engine does not treat it as an
    interrupt. It never leaves the wrapper: `make_sampler_wrapper` catches it around the executor.
    """

    def __init__(self, x0: Any, steps_done: int, steps_total: int, x: Any = None) -> None:
        super().__init__(steps_done, steps_total)
        self.x0 = x0  # the denoised prediction of the step in flight
        self.x = x  # the sampler's latent at that step, before its update
        self.steps_done = steps_done
        self.steps_total = steps_total


@dataclass(frozen=True)
class Verdict:
    """The answer to a skip request."""

    ok: bool
    reason: str | None = None  # one of REASONS when not ok
    steps_done: int = 0  # steps finished when the request was taken
    steps_total: int = 0  # steps of the active pass; 0 when there is none
    already: bool = False  # a skip was already asked for this pass (idempotent, still ok)


@dataclass
class _Pass:
    number: int
    total: int
    done: int = 0
    asked: bool = False
    active: bool = True
    outcome: str | None = None
    steps_done: int = 0


class SkipRegistry:
    """What the engine process knows of the sampler passes: one lock, one entry per recent prompt.

    The flag lives in the entry of its prompt and pass, never in a global: a request cannot land on
    another prompt (the engine's own interrupt flag is global and is cleared at each prompt start
    for that reason), and it dies with the pass.
    """

    def __init__(self, keep: int = KEEP_OUTCOMES) -> None:
        self._lock = threading.Lock()
        self._prompts: OrderedDict[str, list[_Pass]] = OrderedDict()
        self._keep = keep

    def _current(self, prompt_id: str) -> _Pass | None:
        passes = self._prompts.get(prompt_id)
        return passes[-1] if passes else None

    def begin_pass(self, prompt_id: str, total: int) -> None:
        """A sampler pass starts (the wrapper's entry); a prompt keeps every pass it ran."""
        with self._lock:
            passes = self._prompts.pop(prompt_id, [])
            passes.append(_Pass(len(passes) + 1, total))
            self._prompts[prompt_id] = passes
            while len(self._prompts) > self._keep:
                self._prompts.popitem(last=False)

    def note_step(self, prompt_id: str, step: int, total: int) -> bool:
        """A step boundary (`step` is the engine's 0-based index): true to stop here."""
        with self._lock:
            entry = self._current(prompt_id)
            if entry is None or not entry.active:
                return False
            entry.done = step + 1
            # A request is accepted only for an in-flight step before the last; a counter that
            # overruns the schedule (dpm_adaptive counts accepted and rejected steps) never stops.
            return entry.asked and entry.done < total

    def end_pass(self, prompt_id: str, outcome: str, steps_done: int) -> None:
        """A pass ends with `outcome`; its flag ends with it."""
        with self._lock:
            entry = self._current(prompt_id)
            if entry is not None:
                entry.active = False
                entry.asked = False
                entry.outcome = outcome
                entry.steps_done = steps_done

    def request(self, prompt_id: str, is_running: Callable[[str], bool]) -> Verdict:
        """Asks for a skip. The check and the flag are one step under the lock, so a callback sees
        either the flag with the counter it was judged on, or neither."""
        if not is_running(prompt_id):
            return Verdict(False, NOT_RUNNING)
        with self._lock:
            entry = self._current(prompt_id)
            if entry is None or not entry.active:
                return Verdict(False, NOT_SAMPLING)
            # The next boundary is index `done`; it may stop only if it is not the last one.
            if entry.done >= entry.total - 1:
                return Verdict(False, LAST_STEP, entry.done, entry.total)
            if entry.done < 1:
                return Verdict(False, TOO_EARLY, entry.done, entry.total)
            again = entry.asked
            entry.asked = True
            return Verdict(True, None, entry.done, entry.total, already=again)

    def outcome(self, prompt_id: str) -> list[dict[str, Any]] | None:
        """What each pass of a prompt did; None while one runs or when the prompt is unknown."""
        with self._lock:
            passes = self._prompts.get(prompt_id)
            if not passes or any(p.active for p in passes):
                return None
            return [
                {
                    "pass": p.number,
                    "outcome": p.outcome,
                    "steps_done": p.steps_done,
                    "steps_total": p.total,
                }
                for p in passes
            ]


def _take(seq: Any, picks: list[int]) -> Any:
    """`seq` at `picks`, in the type it came in (a list stays a list, a tensor a tensor)."""
    if isinstance(seq, list | tuple):
        return [seq[i] for i in picks]
    return seq[picks]


def finish_sigmas(sigmas: Any, step: int, most: int = FINISH_STEPS) -> Any:
    """The schedule left after `step` steps done, thinned to at most `most` steps.

    `sigmas[step:]` has `left = len(sigmas) - 1 - step` steps. With `left <= most` it is returned
    as it stands; otherwise `most` steps are kept, their ends picked evenly by index and the last
    one the schedule's own last sigma, so the finish still ends where the run would have.
    """
    left = len(sigmas) - 1 - step
    if left <= most or most < 1:
        return sigmas[step:]
    picks = [step + (2 * k * left + most) // (2 * most) for k in range(most + 1)]
    return _take(sigmas, picks)


def _is_unipc(executor: Any) -> bool:
    """uni_pc runs in a VP-scaled space and calls back after its update: its latent at the
    callback is not the Euler-space latent the re-entry needs."""
    function = getattr(getattr(executor, "class_obj", None), "sampler_function", None)
    name = getattr(function, "__name__", "").replace("_", "")
    return "unipc" in name


def _close(a: Any, b: Any) -> bool:
    """`a` equals `b` up to the re-entry tolerance, relative to the largest value of `b`."""
    gap, size = abs(a - b), abs(b)
    gap = gap.max() if hasattr(gap, "max") else gap
    size = size.max() if hasattr(size, "max") else size
    return bool(float(gap) <= REENTRY_TOLERANCE * (float(size) + 1e-6))


def finish_pass(
    executor: Any,
    model_wrap: Any,
    sigmas: Any,
    extra_args: Any,
    callback: Callable[..., Any] | None,
    noise: Any,
    denoise_mask: Any,
    disable_pbar: bool,
    stop: SkipSampling,
) -> Any:
    """The output of a skipped pass: the rest of the schedule, thinned, run from the step's latent.

    The callback of step `i = s - 1` hands the latent `x` at `sigmas[i]` and its prediction `x0`
    before the sampler's update, so the latent at `sigmas[s]` (`s` steps done) is the sampler's
    own Euler step, `x_s = x0 + (x - x0) * sigmas[s] / sigmas[i]` (equal to `x + d * dt` with
    `d = (x - x0) / sigmas[i]`; no model call).

    `KSAMPLER.sample` starts a sampler at `noise_scaling(sigmas[0], noise, latent_image,
    max_denoise)`: `noise * sigma (or * sqrt(1 + sigma**2) at the model's top sigma) + latent_image`
    for the eps and v models, `sigma * noise + (1 - sigma) * latent_image` for the flow (CONST)
    ones. With the noise zero, `max_denoise` drops out and the start is `latent_image` (eps, v) or
    `(1 - sigma) * latent_image` (CONST). So the re-entry passes `noise * 0` and
    `latent_image = inverse_noise_scaling(sigma, x_s)` (identity, or `x_s / (1 - sigma)`), the
    latent the engine's own advanced sampler carries into a pass that starts at a step with its
    noise off; the scaling then lands on `x_s`, and `_close` checks it does (a model whose
    scaling cannot, raises, and the caller falls back to `x0`). The sampler, guider, cfg and seed
    are the request's (`executor`, `extra_args`), so an ancestral sampler draws the same noise.

    Progress is reported to the engine's callback as the last steps of the run: the finish's step
    `j` is the run's step `total - steps + j`. A pass with a mask (inpaint) or a uni_pc sampler is
    not re-entered: it returns `x0`, as does any caller on error.
    """
    done, total = stop.steps_done, stop.steps_total
    if stop.x is None or denoise_mask is not None or _is_unipc(executor):
        return stop.x0
    ratio = float(sigmas[done]) / float(sigmas[done - 1])
    x_done = stop.x0 + (stop.x - stop.x0) * ratio
    tail = finish_sigmas(sigmas, done)
    steps = len(tail) - 1
    sampling = model_wrap.inner_model.model_sampling
    latent = sampling.inverse_noise_scaling(tail[0], x_done)
    if not _close(sampling.noise_scaling(tail[0], noise * 0, latent, False), x_done):
        raise ValueError("the model's noise scaling cannot re-enter at the step's latent")

    def reporting(step, x0, x, total_steps):
        if callback is not None:
            callback(total - steps + step, x0, x, total)

    return executor(model_wrap, tail, extra_args, reporting, noise * 0, latent, None, disable_pbar)


def make_sampler_wrapper(
    registry: SkipRegistry,
    prompt_id: Callable[[], str | None],
    on_skipped: Callable[[str, int, int], None] | None = None,
) -> Callable[..., Any]:
    """The `SAMPLER_SAMPLE` wrapper. With no prompt id, or no skip asked, it is a pass-through.

    The signature is the engine's `WrapperExecutor.execute(self, sigmas, extra_args, callback,
    noise, latent_image, denoise_mask, disable_pbar)` seen from the wrapper (`comfy/samplers.py`
    `inner_sample`, `comfy/patcher_extension.py`): `executor` first, then the sampler's arguments.
    """

    def wrapper(
        executor,
        model_wrap,
        sigmas,
        extra_args,
        callback,
        noise,
        latent_image=None,
        denoise_mask=None,
        disable_pbar=False,
    ):
        pid = prompt_id()
        total = max(len(sigmas) - 1, 0)

        def run(cb):
            args = (model_wrap, sigmas, extra_args, cb, noise)
            return executor(*args, latent_image, denoise_mask, disable_pbar)

        if pid is None:
            return run(callback)
        registry.begin_pass(pid, total)

        def watching(step, x0, x, total_steps):
            stop = registry.note_step(pid, step, total)
            if callback is not None:
                callback(step, x0, x, total_steps)  # progress, preview and the x0 output first
            if stop:
                raise SkipSampling(x0, step + 1, total, x)

        try:
            out = run(watching)
        except SkipSampling as stop:
            registry.end_pass(pid, SKIPPED, stop.steps_done)  # the flag is dead before the finish
            try:
                out = finish_pass(
                    executor,
                    model_wrap,
                    sigmas,
                    extra_args,
                    callback,
                    noise,
                    denoise_mask,
                    disable_pbar,
                    stop,
                )
            except Exception as err:  # the step's x0, as the engine's own x0 output takes it
                log.warning("skip: the finish failed, the frame is the step's estimate: %s", err)
                out = stop.x0
            except BaseException:  # the engine's interrupt ends the job as it always does
                registry.end_pass(pid, FAILED, 0)
                raise
            if on_skipped is not None:
                on_skipped(pid, stop.steps_done, stop.steps_total)
            return out
        except BaseException:
            registry.end_pass(pid, FAILED, 0)
            raise
        registry.end_pass(pid, COMPLETED, total)
        return out

    return wrapper


def handle_skip_request(
    registry: SkipRegistry, body: Any, is_running: Callable[[str], bool]
) -> tuple[int, dict[str, Any]]:
    """`POST /onart/skip` `{prompt_id}` as a pure function: (HTTP status, JSON body).

    200 `{ok: true, steps_done, steps_total, already}`, where `steps_done` is the steps the frame
    will be made with: the sampler stops at the end of the step in flight, one past the steps
    finished when the request was taken (the number `onart.skipped` then announces); 409
    `{ok: false, reason, steps_done, steps_total}` for a refusal, `steps_done` the steps finished;
    400 `{ok: false, reason: "bad_request"}`. The engine secret is checked by the pack's guard
    before this.
    """
    prompt_id = body.get("prompt_id") if isinstance(body, dict) else None
    if not isinstance(prompt_id, str) or not prompt_id:
        return 400, {"ok": False, "reason": "bad_request"}
    verdict = registry.request(prompt_id, is_running)
    if not verdict.ok:
        counts = {"steps_done": verdict.steps_done, "steps_total": verdict.steps_total}
        return 409, {"ok": False, "reason": verdict.reason, **counts}
    stops_at = {"steps_done": verdict.steps_done + 1, "steps_total": verdict.steps_total}
    return 200, {"ok": True, **stops_at, "already": verdict.already}
