"""The skip mechanism (skip.py) on fakes: no model, no GPU, no network.

The engine's own `WrapperExecutor` runs the wrapper; the engine's source lines the wrapper relies on
are pinned in the last test, so an engine bump fails a test, not a frame.
"""

import threading

import pytest
import skip as sk
from skip_fakes import (
    COMFY_ROOT,
    SAMPLERS,
    ConstSampling,
    EpsSampling,
    FakeModel,
    ImgToImgSampling,
    TargetModel,
    dpm_adaptive,
    euler,
    euler_ancestral,
    run_pass,
    sigmas_for,
)

PID = "prompt-1"
STEPS = 8
SIGMAS = sigmas_for(STEPS)
BIG_STEPS = 25
BIG = sigmas_for(BIG_STEPS)
FLOW = sigmas_for(BIG_STEPS, top=1.0)  # a flow model's sigmas stay in (0, 1]


def running(*ids):
    return lambda pid: pid in ids


def first_eval_call(name, step):
    """The model call in which sampler `name` starts step `step` (heun makes two calls a step)."""
    return 2 * step + 1 if name == "heun" else step + 1


class Recorder:
    """The engine's own callback (progress, preview, x0_output): records what it was handed."""

    def __init__(self, total=STEPS):
        self.total = total
        self.steps = []
        self.x0 = {}
        self.x = {}
        self.x0_output = {}

    def __call__(self, step, x0, x, total_steps):
        self.steps.append(step)
        self.x0[step] = x0
        self.x[step] = x
        self.x0_output["x0"] = x0
        assert total_steps == self.total


def setup(
    skip_at_step=None, name="euler", pid=PID, run_ids=(PID,), model_class=FakeModel, sampling=None
):
    """A wrapper on a fresh registry, and a model asking for a skip as `skip_at_step` starts."""
    registry = sk.SkipRegistry()
    skipped = []
    wrapper = sk.make_sampler_wrapper(registry, lambda: pid, lambda *a: skipped.append(a))
    verdicts = []

    def on_eval(call):
        if skip_at_step is not None and call == first_eval_call(name, skip_at_step):
            verdicts.append(registry.request(PID, running(*run_ids)))

    return registry, wrapper, model_class(on_eval, sampling), skipped, verdicts


def skip_after(done, sigmas=BIG, **kw):
    """A skip that lands once `done` steps are finished, on a 25-step euler schedule."""
    registry, wrapper, model, skipped, _ = setup(done - 1, **kw)
    seen = Recorder(len(sigmas) - 1)
    out = run_pass(euler, sigmas, [wrapper], seen, model)
    return registry, model, skipped, seen, out


def by_hand(seen, done, model, sigmas=BIG):
    """The finish worked out here: the euler step to `sigmas[done]` from the step's latent and
    estimate, then euler over the thinned tail, on a model that has made the same calls."""
    x0, x = seen.x0[done - 1], seen.x[done - 1]
    x_done = x0 + (x - x0) * sigmas[done] / sigmas[done - 1]
    twin = type(model)()
    twin.calls = done
    return euler(twin, x_done, sk.finish_sigmas(sigmas, done))


@pytest.mark.parametrize("name", sorted(SAMPLERS))
def test_no_request_is_a_bit_exact_pass_through(name):
    fn = SAMPLERS[name]
    plain = Recorder()
    expected = run_pass(fn, SIGMAS, [], plain)
    registry, wrapper, model, skipped, _ = setup(None, name)
    watched = Recorder()
    got = run_pass(fn, SIGMAS, [wrapper], watched, model)
    assert got == expected
    assert watched.steps == plain.steps == list(range(STEPS))
    assert watched.x0 == plain.x0
    assert skipped == []
    done = {"pass": 1, "outcome": sk.COMPLETED, "steps_done": STEPS, "steps_total": STEPS}
    assert registry.outcome(PID) == [done]


@pytest.mark.parametrize("name", sorted(set(SAMPLERS) - {"uni_pc"}))
@pytest.mark.parametrize("step", [1, 3, STEPS - 2])
def test_a_skip_ends_the_pass_with_a_finish_and_reports_it(name, step):
    registry, wrapper, model, skipped, verdicts = setup(step, name)
    seen = Recorder()
    run_pass(SAMPLERS[name], SIGMAS, [wrapper], seen, model)

    done = step + 1
    left = min(STEPS - done, sk.FINISH_STEPS)
    assert verdicts[0].ok and verdicts[0].steps_done == step and verdicts[0].steps_total == STEPS
    # the step in flight reported, then the finish's steps as the last of the run
    assert seen.steps == list(range(done)) + list(range(STEPS - left, STEPS))
    assert model.calls <= first_eval_call(name, step) + 2 * left  # heun makes two calls a step
    assert skipped == [(PID, done, STEPS)]
    outcome = {"pass": 1, "outcome": sk.SKIPPED, "steps_done": done, "steps_total": STEPS}
    assert registry.outcome(PID) == [outcome]


@pytest.mark.parametrize("mask", [None, 1.0])
def test_a_masked_or_uni_pc_pass_keeps_the_step_estimate(mask):
    name = "euler" if mask else "uni_pc"
    full = Recorder()
    run_pass(SAMPLERS[name], SIGMAS, [], full)
    registry, wrapper, model, skipped, _ = setup(3, name)
    seen = Recorder()
    out = run_pass(SAMPLERS[name], SIGMAS, [wrapper], seen, model, denoise_mask=mask)
    assert out == full.x0[3] and seen.steps == [0, 1, 2, 3]
    assert model.calls == first_eval_call(name, 3) and skipped == [(PID, 4, STEPS)]


def test_a_skip_at_step_10_of_25_makes_exactly_three_more_calls_and_returns_their_output():
    _, model, skipped, seen, out = skip_after(10)
    assert model.calls == 10 + 3
    assert seen.steps == list(range(10)) + [22, 23, 24]  # the run's last three steps
    assert out == pytest.approx(by_hand(seen, 10, model))
    assert skipped == [(PID, 10, BIG_STEPS)]


@pytest.mark.parametrize("sampling", [EpsSampling, ConstSampling])
@pytest.mark.parametrize("done", [10, 23])
def test_the_finish_continues_the_steps_latent_whatever_the_models_noise_scaling(sampling, done):
    sigmas = FLOW if sampling is ConstSampling else BIG
    _, model, _, seen, out = skip_after(done, sigmas, sampling=sampling())
    assert out == pytest.approx(by_hand(seen, done, model, sigmas), rel=1e-6)


def test_a_skip_at_step_23_of_25_runs_the_two_left_steps_as_scheduled():
    full = Recorder(BIG_STEPS)
    whole = run_pass(euler, BIG, [], full)
    _, model, _, seen, out = skip_after(23)
    assert model.calls == 23 + 2 and seen.steps == list(range(25))
    assert out == pytest.approx(whole, rel=1e-6)  # the same steps a whole run takes


def test_a_finish_ends_nearer_the_picture_than_the_steps_estimate():
    _, _, _, seen, out = skip_after(3, model_class=TargetModel)
    assert abs(out - TargetModel.TARGET) < abs(seen.x0[2] - TargetModel.TARGET) / 3


def test_the_same_skip_on_the_same_seed_gives_the_same_frame_twice():
    first = skip_after(10)[4]
    assert skip_after(10)[4] == first
    ancestral = [setup(9, "euler_ancestral") for _ in range(2)]
    runs = [
        run_pass(euler_ancestral, BIG, [w], Recorder(BIG_STEPS), m) for _, w, m, _, _ in ancestral
    ]
    assert runs[0] == runs[1]


def test_a_finish_that_raises_returns_the_step_estimate_and_the_pass_ends_skipped():
    registry, wrapper, model, skipped, _ = setup(9)
    inner = model.on_eval

    def explode(call):
        inner(call)
        if call == 11:  # the finish's first call
            raise RuntimeError("out of memory")

    model.on_eval = explode
    seen = Recorder(BIG_STEPS)
    out = run_pass(euler, BIG, [wrapper], seen, model)
    assert out == seen.x0[9] and skipped == [(PID, 10, BIG_STEPS)]
    assert registry.outcome(PID)[0]["outcome"] == sk.SKIPPED


def test_a_noise_scaling_that_cannot_re_enter_returns_the_step_estimate():
    _, model, skipped, seen, out = skip_after(10, sampling=ImgToImgSampling())
    assert out == seen.x0[9] and model.calls == 10 and skipped == [(PID, 10, BIG_STEPS)]


def test_the_engines_interrupt_during_the_finish_ends_the_job_as_an_interrupt():
    registry, wrapper, model, skipped, _ = setup(9)
    inner = model.on_eval

    def interrupt(call):
        inner(call)
        if call == 11:
            raise FakeInterrupt()

    model.on_eval = interrupt
    with pytest.raises(FakeInterrupt):
        run_pass(euler, BIG, [wrapper], Recorder(BIG_STEPS), model)
    assert skipped == [] and registry.outcome(PID)[0]["outcome"] == sk.FAILED


@pytest.mark.parametrize(
    ("step", "kept"),
    [
        (10, [10, 15, 20, 25]),  # fifteen left: three steps, evenly by index
        (4, [4, 11, 18, 25]),
        (21, [21, 22, 24, 25]),  # four left: still three
        (22, [22, 23, 24, 25]),  # three left: as scheduled
        (24, [24, 25]),
    ],
)
def test_the_thinned_schedule_ends_on_the_last_sigma(step, kept):
    sigmas = list(range(26))  # each sigma is its own index
    assert sk.finish_sigmas(sigmas, step) == kept


def test_a_request_at_step_zero_is_refused_too_early():
    registry, wrapper, model, skipped, verdicts = setup(0)
    run_pass(euler, SIGMAS, [wrapper], Recorder(), model)
    assert verdicts[0] == sk.Verdict(False, sk.TOO_EARLY, 0, STEPS)
    assert skipped == [] and registry.outcome(PID)[0]["outcome"] == sk.COMPLETED


def test_a_request_while_the_last_step_runs_is_refused():
    registry, wrapper, model, skipped, verdicts = setup(STEPS - 1)
    run_pass(euler, SIGMAS, [wrapper], Recorder(), model)
    assert verdicts[0] == sk.Verdict(False, sk.LAST_STEP, STEPS - 1, STEPS)
    assert skipped == [] and registry.outcome(PID)[0]["steps_done"] == STEPS


def test_refusals_outside_a_pass():
    registry = sk.SkipRegistry()
    assert registry.request(PID, running()) == sk.Verdict(False, sk.NOT_RUNNING)
    assert registry.request(PID, running(PID)) == sk.Verdict(False, sk.NOT_SAMPLING)  # no pass yet
    registry2, wrapper2, model2, _, _ = setup(None)
    run_pass(euler, SIGMAS, [wrapper2], Recorder(), model2)
    assert registry2.request(PID, running(PID)) == sk.Verdict(False, sk.NOT_SAMPLING)  # decoding


def test_a_request_never_reaches_another_prompt():
    registry = sk.SkipRegistry()
    wrapper = sk.make_sampler_wrapper(registry, lambda: "A")
    seen = []

    def on_eval(call):
        if call == 3:  # "B" runs but has no pass of its own
            seen.append(registry.request("B", running("A", "B")))

    out = run_pass(euler, SIGMAS, [wrapper], Recorder(), FakeModel(on_eval))
    assert seen == [sk.Verdict(False, sk.NOT_SAMPLING)]
    assert out == run_pass(euler, SIGMAS, [], Recorder())


def test_a_second_request_is_idempotent():
    registry, wrapper, model, skipped, verdicts = setup(2)
    inner = model.on_eval

    def twice(call):
        inner(call)
        if call == 3:
            verdicts.append(registry.request(PID, running(PID)))

    model.on_eval = twice
    run_pass(euler, SIGMAS, [wrapper], Recorder(), model)
    assert [v.ok for v in verdicts] == [True, True]
    assert [v.already for v in verdicts] == [False, True]
    assert skipped == [(PID, 3, STEPS)]


def test_an_error_ends_the_pass_and_the_flag_dies_with_it():
    registry, wrapper, model, skipped, _ = setup(2)
    inner = model.on_eval

    def explode(call):
        inner(call)
        if call == 3:
            raise RuntimeError("out of memory")

    model.on_eval = explode
    with pytest.raises(RuntimeError):
        run_pass(euler, SIGMAS, [wrapper], Recorder(), model)
    assert skipped == []
    assert registry.outcome(PID)[0]["outcome"] == sk.FAILED
    # the next pass of the same prompt does not inherit the flag
    again = run_pass(euler, SIGMAS, [wrapper], Recorder(), FakeModel())
    assert again == run_pass(euler, SIGMAS, [], Recorder()) and skipped == []


class FakeInterrupt(BaseException):
    """The engine's InterruptProcessingException (a BaseException)."""


def test_the_engines_own_interrupt_beats_a_pending_skip():
    registry, wrapper, model, skipped, _ = setup(2)
    inner = model.on_eval

    def interrupt(call):
        inner(call)
        if call == 3:
            raise FakeInterrupt()

    model.on_eval = interrupt
    with pytest.raises(FakeInterrupt):
        run_pass(euler, SIGMAS, [wrapper], Recorder(), model)
    assert skipped == [] and registry.outcome(PID)[0]["outcome"] == sk.FAILED


def test_a_sampler_that_catches_exception_cannot_swallow_the_stop():
    def careless(model, x, sigmas, extra_args=None, callback=None, disable=None):
        for i in range(len(sigmas) - 1):
            denoised = model(x, sigmas[i])
            try:
                callback({"x": x, "i": i, "sigma": sigmas[i], "denoised": denoised})
            except Exception:  # the stop must go through this
                pass
            x = denoised
        return x

    registry, wrapper, model, skipped, _ = setup(3)
    run_pass(careless, SIGMAS, [wrapper], Recorder(), model)
    assert skipped == [(PID, 4, STEPS)]
    assert not issubclass(sk.SkipSampling, Exception)


def test_no_prompt_id_means_untouched():
    registry = sk.SkipRegistry()
    wrapper = sk.make_sampler_wrapper(registry, lambda: None)
    handed = []
    got = run_pass(euler, SIGMAS, [wrapper], lambda step, x0, x, total: handed.append(step))
    assert got == run_pass(euler, SIGMAS, [], None)
    assert handed == list(range(STEPS)) and registry.outcome(PID) is None


def test_two_passes_of_a_prompt_are_each_their_own():
    registry = sk.SkipRegistry()
    wrapper = sk.make_sampler_wrapper(registry, lambda: PID)
    first = FakeModel(lambda call: call == 3 and registry.request(PID, running(PID)))
    out1 = run_pass(euler, SIGMAS, [wrapper], Recorder(), first)
    second = run_pass(euler, SIGMAS, [wrapper], Recorder(), FakeModel())  # runs whole
    assert second == run_pass(euler, SIGMAS, [], Recorder())
    assert out1 != second
    passes = [(p["pass"], p["outcome"], p["steps_done"]) for p in registry.outcome(PID)]
    assert passes == [(1, sk.SKIPPED, 3), (2, sk.COMPLETED, STEPS)]


def test_a_counter_that_overruns_the_schedule_never_stops():
    registry = sk.SkipRegistry()
    registry.begin_pass(PID, 4)
    assert registry.request(PID, running(PID)).reason == sk.TOO_EARLY
    assert registry.note_step(PID, 10, 4) is False


def test_the_adaptive_sampler_runs_through_the_wrapper_unharmed():
    registry, wrapper, model, skipped, _ = setup(None)
    got = run_pass(dpm_adaptive, SIGMAS, [wrapper], None, model)
    assert got == run_pass(dpm_adaptive, SIGMAS, [], None)


def test_other_wrappers_on_the_same_hook_compose_in_either_order():
    log = []

    def other(executor, model_wrap, sigmas, extra_args, callback, noise, *rest):
        log.append("other")
        return executor(model_wrap, sigmas, extra_args, callback, noise, *rest)

    expected = skip_after(4)[4]
    for first in (True, False):
        log.clear()
        registry, wrapper, model, skipped, _ = setup(3)
        wrappers = [wrapper, other] if first else [other, wrapper]
        assert run_pass(euler, BIG, wrappers, Recorder(BIG_STEPS), model) == expected
        # a wrapper after ours also sees the finish's sampler call, one before ours only the pass
        assert log == ["other"] * (2 if first else 1)


def test_the_registry_is_bounded():
    registry = sk.SkipRegistry(keep=3)
    for n in range(10):
        registry.begin_pass(f"p{n}", 5)
        registry.end_pass(f"p{n}", sk.COMPLETED, 5)
    assert registry.outcome("p0") is None and registry.outcome("p9") is not None


def test_a_request_from_another_thread_lands_between_two_steps():
    # The route runs on the server's thread, the sampler on the worker's; events order them.
    registry = sk.SkipRegistry()
    wrapper = sk.make_sampler_wrapper(registry, lambda: PID)
    in_step_3, go = threading.Event(), threading.Event()
    verdict = []

    def on_eval(call):
        if call == 3:
            in_step_3.set()
            assert go.wait(5)

    def route():
        assert in_step_3.wait(5)
        verdict.append(registry.request(PID, running(PID)))
        go.set()

    thread = threading.Thread(target=route)
    thread.start()
    out = run_pass(euler, SIGMAS, [wrapper], Recorder(), FakeModel(on_eval))
    thread.join(5)
    assert verdict[0].ok and verdict[0].steps_done == 2
    assert out == skip_after(3, sigmas=SIGMAS)[4]


def test_the_route_answers_in_typed_words():
    registry = sk.SkipRegistry()
    assert sk.handle_skip_request(registry, None, running()) == (
        400,
        {"ok": False, "reason": "bad_request"},
    )
    assert sk.handle_skip_request(registry, {"prompt_id": 5}, running())[0] == 400
    assert sk.handle_skip_request(registry, {"prompt_id": PID}, running()) == (
        409,
        {"ok": False, "reason": "not_running", "steps_done": 0, "steps_total": 0},
    )
    registry.begin_pass(PID, 10)
    registry.note_step(PID, 3, 10)  # 4 steps done: the stop ends step 5, the frame's steps
    body = {"prompt_id": PID}
    assert sk.handle_skip_request(registry, body, running(PID)) == (
        200,
        {"ok": True, "steps_done": 5, "steps_total": 10, "already": False},
    )
    assert sk.handle_skip_request(registry, body, running(PID))[1]["already"] is True


def test_the_hook_matches_the_engines_source():
    text = (COMFY_ROOT / "comfy" / "samplers.py").read_text(encoding="utf8")
    call = "executor.execute(self, sigmas, extra_args, callback, noise, latent_image, denoise_mask,"
    assert call in text
    assert 'callback(x["i"], x["denoised"], x["x"], total_steps)' in text
    signature = (
        "def sample(self, model_wrap, sigmas, extra_args, callback, noise, latent_image=None, "
        "denoise_mask=None, disable_pbar=False):"
    )
    assert signature in text
    assert "WrappersMP.SAMPLER_SAMPLE" in text
