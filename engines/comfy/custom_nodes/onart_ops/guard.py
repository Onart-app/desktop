"""The engine's door: every HTTP route and the websocket answer only a request that carries the
secret the studio made for this engine start.

Without it a local process could read ``/history`` (the graph, with the prompt) or race
``POST /onart/take`` while a session job runs. The studio's launcher hands the secret to
``launch.py`` in the environment (``ONART_ENGINE_SECRET``, never on the command line, which any
process of the account reads); the entry point takes it out of the environment, so no child process
inherits it, and puts the check first in the app's middleware chain, ahead of ComfyUI's own and
over its sub-apps too. A request without it answers a bare 401: no body, no hint. No secret (or a
short one) means every request is refused. The secret is never logged or written.
"""

import hmac
import os
from collections.abc import Awaitable, Callable, MutableMapping

from aiohttp import web

SECRET_ENV = "ONART_ENGINE_SECRET"
# The header the studio's client sends (packages/infra/src/comfy/engine-secret.ts).
SECRET_HEADER = "X-Onart-Engine-Secret"
MIN_SECRET_LENGTH = 32

Handler = Callable[[web.Request], Awaitable[web.StreamResponse]]
Middleware = Callable[[web.Request, Handler], Awaitable[web.StreamResponse]]


def take_secret(environ: MutableMapping[str, str] = os.environ) -> str:
    """Removes the secret from ``environ`` and returns it; an empty string when none was given."""
    return environ.pop(SECRET_ENV, "")


def _bytes(text: str) -> bytes:
    # aiohttp decodes a header with surrogateescape: encoding the same way never raises
    return text.encode("utf-8", "surrogateescape")


def secret_middleware(secret: str) -> Middleware:
    """A middleware that refuses (401, empty) a request whose secret header is not ``secret``."""
    expected = _bytes(secret)
    usable = len(expected) >= MIN_SECRET_LENGTH

    @web.middleware
    async def engine_secret(request: web.Request, handler: Handler) -> web.StreamResponse:
        offered = _bytes(request.headers.get(SECRET_HEADER, ""))
        if not usable or not hmac.compare_digest(offered, expected):
            return web.Response(status=401)
        return await handler(request)

    return engine_secret


def install_guard(app: web.Application, secret: str) -> None:
    """Puts the check first in ``app``'s middlewares; call before the app starts (it freezes)."""
    app.middlewares.insert(0, secret_middleware(secret))
