"""The engine's door (guard.py) on a real aiohttp app: routes, a sub-app, a socket."""

import asyncio
from collections.abc import Awaitable, Callable
from typing import Any

import pytest
from aiohttp import WSServerHandshakeError, web
from aiohttp.test_utils import TestClient, TestServer
from guard import MIN_SECRET_LENGTH, SECRET_ENV, SECRET_HEADER, install_guard, take_secret

SECRET = "s" * 40
ENTRY_PATHS = ["/plain", "/sub/inner", "/history", "/not-a-route"]


def make_app(ran: list[str]) -> web.Application:
    """An app shaped like ComfyUI's: routes, a sub-app (``/internal``), a socket, a middleware."""

    @web.middleware
    async def other(request: web.Request, handler: Any) -> web.StreamResponse:
        ran.append(request.path)
        return await handler(request)

    async def plain(request: web.Request) -> web.Response:
        return web.json_response({"prompt": "zzqxmarkerqxzz"})

    async def sub(request: web.Request) -> web.Response:
        return web.json_response({"sub": True})

    async def socket(request: web.Request) -> web.WebSocketResponse:
        ws = web.WebSocketResponse()
        await ws.prepare(request)
        await ws.send_str("hello")
        await ws.close()
        return ws

    app = web.Application(middlewares=[other])
    app.add_routes([web.get("/plain", plain), web.get("/history", plain), web.get("/ws", socket)])
    inner = web.Application()
    inner.add_routes([web.get("/inner", sub)])
    app.add_subapp("/sub", inner)
    return app


def run(check: Callable[[TestClient, list[str]], Awaitable[None]], secret: str = SECRET) -> None:
    async def main() -> None:
        ran: list[str] = []
        app = make_app(ran)
        install_guard(app, secret)
        async with TestClient(TestServer(app)) as client:
            await check(client, ran)

    asyncio.run(main())


@pytest.mark.parametrize("path", ENTRY_PATHS)
@pytest.mark.parametrize("headers", [{}, {SECRET_HEADER: "wrong"}, {SECRET_HEADER: SECRET + "x"}])
def test_a_request_without_the_secret_answers_401_and_tells_nothing(
    path: str, headers: dict[str, str]
) -> None:
    async def check(client: TestClient, ran: list[str]) -> None:
        response = await client.get(path, headers=headers)
        assert response.status == 401
        assert await response.read() == b""
        assert "www-authenticate" not in response.headers
        assert ran == []  # not even the app's own middleware saw it

    run(check)


@pytest.mark.parametrize("path", ["/plain", "/sub/inner", "/history"])
def test_a_request_with_the_secret_reaches_every_route(path: str) -> None:
    async def check(client: TestClient, ran: list[str]) -> None:
        response = await client.get(path, headers={SECRET_HEADER: SECRET})
        assert response.status == 200
        assert ran == [path]

    run(check)


def test_the_unknown_route_answers_404_only_to_a_caller_with_the_secret() -> None:
    async def check(client: TestClient, ran: list[str]) -> None:
        response = await client.get("/not-a-route", headers={SECRET_HEADER: SECRET})
        assert response.status == 404

    run(check)


def test_a_preflight_without_the_secret_is_refused_too() -> None:
    async def check(client: TestClient, ran: list[str]) -> None:
        response = await client.options("/plain", headers={"Origin": "http://evil.example"})
        assert response.status == 401

    run(check)


def test_the_websocket_opens_only_with_the_secret() -> None:
    async def check(client: TestClient, ran: list[str]) -> None:
        with pytest.raises(WSServerHandshakeError) as refused:
            await client.ws_connect("/ws?clientId=abc")
        assert refused.value.status == 401
        socket = await client.ws_connect("/ws?clientId=abc", headers={SECRET_HEADER: SECRET})
        assert (await socket.receive_str()) == "hello"
        await socket.close()

    run(check)


@pytest.mark.parametrize("secret", ["", "short", "s" * (MIN_SECRET_LENGTH - 1)])
def test_an_engine_with_no_usable_secret_refuses_every_request(secret: str) -> None:
    async def check(client: TestClient, ran: list[str]) -> None:
        for headers in ({}, {SECRET_HEADER: secret}):
            response = await client.get("/plain", headers=headers)
            assert response.status == 401

    run(check, secret)


def test_taking_the_secret_leaves_none_in_the_environment() -> None:
    environ = {SECRET_ENV: SECRET, "OTHER": "kept"}

    assert take_secret(environ) == SECRET
    assert environ == {"OTHER": "kept"}
    assert take_secret(environ) == ""
