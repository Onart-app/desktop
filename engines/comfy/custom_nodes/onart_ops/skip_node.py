"""The ComfyUI glue of the skip (skip.py): the node, its routes and the running prompt's id.

`OnartSkippable` is MODEL in, MODEL out: the same model with the stop wrapper on its sampler
hook, inert until the studio asks for a skip (`POST /onart/skip`).
"""

import comfy.patcher_extension as patcher_extension
from aiohttp import web
from comfy_api.latest import io
from comfy_execution.utils import get_executing_context
from server import PromptServer

from .skip import KEY, SkipRegistry, handle_skip_request, make_sampler_wrapper

REGISTRY = SkipRegistry()


def _executing_prompt_id() -> str | None:
    """The prompt of the node now executing: a ContextVar set around every node call, in the worker
    thread the sampler runs in. Read at call time, so a cached MODEL still reports the right one."""
    context = get_executing_context()
    return None if context is None else context.prompt_id


def _announce(prompt_id: str, steps_done: int, steps_total: int) -> None:
    """Tells the studio's socket where a sampler stopped (the engine's cross-thread sender)."""
    server = PromptServer.instance
    message = {"prompt_id": prompt_id, "steps_done": steps_done, "steps_total": steps_total}
    server.send_sync("onart.skipped", message, server.client_id)


WRAPPER = make_sampler_wrapper(REGISTRY, _executing_prompt_id, _announce)


class OnartSkippable(io.ComfyNode):
    """MODEL in, MODEL out: the model with the skip wrapper on its sampler hook."""

    @classmethod
    def define_schema(cls) -> io.Schema:
        return io.Schema(
            node_id="OnartSkippable",
            display_name="Onart Skippable",
            category="onart",
            description="Lets the studio end this sampler early and finish from the steps done.",
            inputs=[io.Model.Input("model")],
            outputs=[io.Model.Output()],
        )

    @classmethod
    def execute(cls, model) -> io.NodeOutput:
        # A clone, as the LoRA and sampling nodes do: weights are shared, nothing reloads.
        model = model.clone()
        model.add_wrapper_with_key(patcher_extension.WrappersMP.SAMPLER_SAMPLE, KEY, WRAPPER)
        return io.NodeOutput(model)

    @classmethod
    def fingerprint_inputs(cls, model) -> float:
        # NaN never equals itself: the sampler downstream runs again for every prompt. A cached,
        # skipped latent would otherwise answer an identical later prompt as a finished frame.
        return float("nan")


def _is_running(prompt_id: str) -> bool:
    """Whether the engine itself runs the prompt, as its own POST /interrupt decides."""
    running, _queued = PromptServer.instance.prompt_queue.get_current_queue()
    return any(item[1] == prompt_id for item in running)


async def skip_route(request: web.Request) -> web.Response:
    """`POST /onart/skip` `{prompt_id}`: see `handle_skip_request`."""
    try:
        body = await request.json()
    except ValueError:  # not JSON: answered as a bad request below
        body = None
    status, payload = handle_skip_request(REGISTRY, body, _is_running)
    return web.json_response(payload, status=status)


async def skip_outcome_route(request: web.Request) -> web.Response:
    """`GET /onart/skip/<prompt_id>`: what each pass did, for a studio that missed the event."""
    return web.json_response({"passes": REGISTRY.outcome(request.match_info["prompt_id"])})


def register_skip_routes(routes: web.RouteTableDef) -> None:
    """Adds the two routes to ComfyUI's route table, from the entry point (before the server)."""
    routes.post("/onart/skip")(skip_route)
    routes.get("/onart/skip/{prompt_id}")(skip_outcome_route)


SKIP_NODES = [OnartSkippable]
