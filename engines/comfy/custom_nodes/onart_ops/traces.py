"""What the engine keeps of a job in memory, forgotten on the studio's ask.

ComfyUI keeps its stdout and stderr in an in-memory deque (`app.logger.logs`) served at
`GET /internal/logs`: a session job's validation and exception text would stay there after the
session ended. `POST /onart/forget-logs` empties it; the studio calls it from `forget`.
"""

import contextlib
from datetime import datetime
from typing import Any

import app.logger as comfy_logger
from aiohttp import web


def _interceptor_locks() -> list[Any]:
    """The locks the stdout and stderr interceptors hold while they append to the deque."""
    interceptors = (comfy_logger.stdout_interceptor, comfy_logger.stderr_interceptor)
    return [interceptor._lock for interceptor in interceptors if interceptor is not None]


def forget_logs() -> None:
    """Empties the deque but for one blank line.

    The interceptor reads `logs[-1]` before it appends a carriage-return write, so the deque never
    stays empty; the blank line ends in a newline, so the next write is never folded into it.
    """
    logs = comfy_logger.logs
    if logs is None:
        return
    with contextlib.ExitStack() as held:
        for lock in _interceptor_locks():
            held.enter_context(lock)
        logs.clear()
        logs.append({"t": datetime.now().isoformat(), "m": "\n"})


async def forget_logs_route(request: web.Request) -> web.Response:
    """`POST /onart/forget-logs`: `forget_logs()`."""
    forget_logs()
    return web.json_response({"ok": True})


def register_trace_routes(routes: web.RouteTableDef) -> None:
    """Adds the route to ComfyUI's route table, from the entry point (before the server)."""
    routes.post("/onart/forget-logs")(forget_logs_route)
