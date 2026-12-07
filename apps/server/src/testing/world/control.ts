/**
 * The control server of the world: a second HTTP server on 127.0.0.1 (port 0) next to the studio, so a reviewer or the
 * broker can flip a scene's states with `curl` while the SPA stays open, and stop the world. It calls the studio through
 * the typed client (the same calls the SPA or an agent would make) and flips the fake hosts' switches. It does nothing
 * the world's own README does not list. A request must name this server in `Host` and carry no `Origin`
 * (a web page in a browser cannot drive it).
 */
import { createServer } from 'node:http';

import { HUB_PAGE } from '@onart/contracts';
import { ORPCError } from '@orpc/client';
import { z } from 'zod';

import { PRESETS } from './presets.ts';
import { QWEN } from './scene-kit.ts';

import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { FollowTarget } from './follow.ts';
import type { Scene } from './scenes.ts';
import type { World } from './world.ts';

/** A running control server. */
export interface Control {
  readonly url: string;
  stop(): Promise<void>;
}

/** What the control server asks of its host process. */
export interface ControlHost {
  /** `POST /control/stop`: stop the world (called after the answer is sent). */
  stop(): void;
  /** `POST /control/follow`: exit when this process is gone. */
  follow(target: FollowTarget): void;
  /** The process being followed now, if any (for `GET /control/state`). */
  following(): FollowTarget | undefined;
}

/** The body of `POST /control/follow`: a process by PID, start time and image path (all three must match). */
const FollowBodySchema = z.strictObject({
  pid: z.int().positive(),
  startedAt: z.iso.datetime(),
  exePath: z.string().min(1),
});

const send = (response: ServerResponse, status: number, body: unknown): void => {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body, null, 2));
};

const readBody = async (request: IncomingMessage): Promise<unknown> => {
  const text = Buffer.concat(await Array.fromAsync<Buffer>(request))
    .toString('utf8')
    .trim();
  return text === '' ? undefined : JSON.parse(text);
};

/** Calls `client.<a>.<b>(input)` by the dotted path of the procedure. */
const callProcedure = (world: World, path: string, input: unknown): Promise<unknown> => {
  let target: unknown = world.client;
  for (const part of path.split('.')) {
    if (part === '' || part === 'events' || part.startsWith('_')) {
      throw new Error(`"${path}" is not a procedure`);
    }
    target = (target as Record<string, unknown>)[part];
  }
  if (typeof target !== 'function') {
    throw new Error(`"${path}" is not a procedure`);
  }
  return (target as (input: unknown) => Promise<unknown>)(input);
};

/** The summary `GET /control/state` answers: the switches, the Qwen files' states and the fake llama-server's chats (count and the last body). */
const stateOf = async (world: World, scene: Scene, host: ControlHost) => {
  const files = (await world.client.models.files()).find((target) => target.id === QWEN);
  const hub = await world.client.loras.hubList({ model: QWEN, limit: HUB_PAGE.max });
  return {
    scene,
    url: world.studio.url,
    following: host.following() ?? null,
    switches: {
      ...world.switches,
      heldLoras: [...world.switches.heldLoras],
      heldModels: [...world.switches.heldModels],
    },
    qwenFiles: files?.files.map((file) => ({
      role: file.role,
      variant: file.variant?.id,
      chosen: file.variant?.chosen,
      name: file.name,
      state: file.status.state,
      download: file.download?.percent,
    })),
    hub: {
      fetch: hub.fetch,
      repos: hub.total,
      filled: hub.items.filter((item) => item.files).length,
    },
    stubStepMs: world.switches.stubStepMs,
    network: await world.network.facts(),
    llamaChats: { count: world.llama.chats.length, last: world.llama.chats.at(-1)?.body ?? null },
  };
};

type Route = (world: World, query: URLSearchParams, body: unknown) => Promise<unknown>;

/** Adds or removes `key` in `set` by the `on` query (`on=0` removes). */
const toggle = (set: Set<string>, key: string, query: URLSearchParams): string[] => {
  if (query.get('on') === '0') {
    set.delete(key);
  } else {
    set.add(key);
  }
  return [...set];
};

/** The switches that are not procedures. */
const ROUTES: Readonly<Record<string, Route>> = {
  'POST /control/hf/mode': (world, query) => {
    const mode = query.get('mode');
    if (mode !== 'ok' && mode !== 'offline' && mode !== 'rate-limited') {
      throw new Error('mode must be ok, offline or rate-limited');
    }
    world.switches.hubMode = mode;
    return Promise.resolve({ hubMode: mode });
  },
  'POST /control/hf/hold': (world, query) => {
    const key = query.get('key') ?? '';
    if (!world.repoFiles.has(key.split('/').slice(0, 2).join('/'))) {
      throw new Error('key is <owner>/<repo>/<path>');
    }
    return Promise.resolve({ heldLoras: toggle(world.switches.heldLoras, key, query) });
  },
  'POST /control/hf/expire': (world) => {
    world.expireHubCache();
    return Promise.resolve({ expired: true });
  },
  'POST /control/models/hold': (world, query) => {
    const file = query.get('file') ?? '';
    if (!world.blobs.has(file)) {
      throw new Error(`unknown model file "${file}"; GET /control/files lists them`);
    }
    return Promise.resolve({ heldModels: toggle(world.switches.heldModels, file, query) });
  },
  'POST /control/models/file': (world, query) => {
    const name = query.get('name') ?? '';
    world.setModelFile(name, query.get('present') !== '0');
    return Promise.resolve({ name, present: query.get('present') !== '0' });
  },
  'GET /control/files': (world) =>
    Promise.resolve(
      [...world.blobs.values()].map((blob) => ({
        name: blob.name,
        folder: blob.folder,
        bytes: blob.content.length,
      })),
    ),
  'GET /control/presets': () =>
    Promise.resolve(
      Object.fromEntries(Object.entries(PRESETS).map(([name, preset]) => [name, preset.about])),
    ),
};

const errorBody = (error: unknown) =>
  error instanceof ORPCError
    ? { ok: false, code: String(error.code), message: error.message, data: error.data as unknown }
    : { ok: false, message: error instanceof Error ? error.message : String(error) };

/** True when the request names this server in `Host` and has no `Origin`. */
const isOwnRequest = (request: IncomingMessage, port: number): boolean => {
  const host = request.headers.host;
  return (
    request.headers.origin === undefined &&
    (host === `127.0.0.1:${String(port)}` || host === `localhost:${String(port)}`)
  );
};

/** Handles `POST /control/follow`: records the process to follow. */
const follow = async (request: IncomingMessage, host: ControlHost) => {
  const parsed = FollowBodySchema.safeParse(await readBody(request));
  if (!parsed.success) {
    throw new Error(`follow needs { pid, startedAt, exePath }: ${z.prettifyError(parsed.error)}`);
  }
  // after the answer is out: a target that is gone already makes the world leave at once, closing this connection
  setImmediate(() => {
    host.follow(parsed.data);
  });
  return { following: parsed.data };
};

/** Runs one request against the world; answers the HTTP status and body. */
const handle = async (
  request: IncomingMessage,
  world: World,
  scene: Scene,
  host: ControlHost,
): Promise<{ status: number; body: unknown }> => {
  const url = new URL(request.url ?? '/', 'http://control');
  const key = `${request.method ?? 'GET'} ${url.pathname}`;
  if (key === 'GET /control/state') {
    return { status: 200, body: await stateOf(world, scene, host) };
  }
  if (key === 'POST /control/follow') {
    return { status: 200, body: { ok: true, result: await follow(request, host) } };
  }
  if (key.startsWith('POST /control/rpc/')) {
    const path = url.pathname.slice('/control/rpc/'.length);
    return {
      status: 200,
      body: { ok: true, result: await callProcedure(world, path, await readBody(request)) },
    };
  }
  if (key.startsWith('POST /control/preset/')) {
    const name = decodeURIComponent(url.pathname.slice('/control/preset/'.length));
    const preset = PRESETS[name];
    if (preset === undefined) {
      return {
        status: 404,
        body: { ok: false, message: `no preset "${name}"; GET /control/presets lists them` },
      };
    }
    const unmet = await preset.needs?.(world);
    return unmet === undefined
      ? { status: 200, body: { ok: true, result: await preset.run(world, url.searchParams) } }
      : { status: 409, body: { ok: false, message: `${name} cannot run now: ${unmet}` } };
  }
  const route = ROUTES[key];
  return route === undefined
    ? { status: 404, body: { ok: false, message: `no route ${key}` } }
    : {
        status: 200,
        body: { ok: true, result: await route(world, url.searchParams, await readBody(request)) },
      };
};

/** Starts the control server on 127.0.0.1, port 0. */
export const startControl = async (
  world: World,
  scene: Scene,
  host: ControlHost,
): Promise<Control> => {
  let port = 0;
  const respond = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    if (!isOwnRequest(request, port)) {
      send(response, 403, {
        ok: false,
        message: 'the control server answers only its own Host and no Origin',
      });
    } else if (request.method === 'POST' && request.url === '/control/stop') {
      send(response, 200, { stopping: true });
      setImmediate(() => {
        host.stop();
      });
    } else {
      try {
        const answer = await handle(request, world, scene, host);
        send(response, answer.status, answer.body);
      } catch (error) {
        send(response, 422, errorBody(error));
      }
    }
  };
  const server: Server = createServer((request, response) => {
    void respond(request, response);
  });
  await new Promise<void>((done) => {
    server.listen(0, '127.0.0.1', done);
  });
  port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${String(port)}`,
    stop: () =>
      new Promise<void>((done) => {
        server.closeAllConnections();
        server.close(() => {
          done();
        });
      }),
  };
};
