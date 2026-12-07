import { createHash } from 'node:crypto';
import { createServer } from 'node:http';

import { ENGINE_SECRET_HEADER } from '../engine-secret.ts';
import { systemStatsBody } from './fake-comfy-devices.ts';
import { frameOf, textFrame } from './fake-comfy-frames.ts';
import { deliverOrHold, makeQuiet, onQueueRead, quietKnobs } from './fake-comfy-quiet.ts';
import { answerSkip, skipNodeInfo } from './fake-comfy-skip.ts';

import type { FakeDevice } from './fake-comfy-devices.ts';
import type { QuietState } from './fake-comfy-quiet.ts';
import type { FakeSkip } from './fake-comfy-skip.ts';
import type { IncomingMessage, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';

/** One WebSocket text message as ComfyUI sends it. */
interface ComfyMessage {
  type: string;
  data: Record<string, unknown>;
}

/** A recorded exchange with the engine (`fixtures/*.json`, written by scripts/record-comfy-fixtures.ts). */
export interface ComfyFixture {
  scenario: string;
  promptId: string;
  clientId: string;
  graph: Record<string, unknown>;
  /** The answer to `POST /prompt`. */
  prompt: { status: number; body: unknown };
  /** Messages the socket got before the POST (the initial `status`). */
  connect: ComfyMessage[];
  /** Messages after the POST, to the end of the prompt. */
  run: ComfyMessage[];
  /** The `run` index after which the recorder sent `POST /interrupt`; null when it did not. */
  interruptAfter: number | null;
  /** `GET /history/<promptId>` after the end. */
  history: unknown;
}

/** A request the fake received. */
interface FakeRequest {
  method: string;
  path: string;
  body: unknown;
}

/** A running fake engine: its port, what it received, and levers for failures. */
export interface FakeComfy {
  readonly port: number;
  readonly requests: FakeRequest[];
  /** How many WebSocket connections were opened so far. */
  connections(): number;
  /** The text messages the engine's client sent on its sockets, in order (the feature handshake first). */
  clientMessages(): string[];
  /** Drops every socket, as a crashed engine would. */
  dropSockets(): void;
  /**
   * Holds the answer to the next `POST /prompt` (the engine already queued the prompt and
   * its first messages flow) until `release` is called; `arrived` resolves once that request is in and held.
   */
  holdPrompt(): { release(): void; readonly arrived: Promise<void> };
  /**
   * The next prompt runs and is listed in `GET /queue` but sends no message until `release` (an engine busy in one long step);
   * `asked` resolves at the first `GET /queue` after that.
   */
  silentRun(): { release(): void; readonly asked: Promise<void> };
  /** `GET /queue` is never answered from now on (an engine too busy to answer); the connection ends with the fake. */
  holdQueue(): void;
  /** `POST /interrupt` empties the queue but the interrupted message never comes. */
  silenceInterrupt(): void;
  /** `GET /history/<id>` and `POST /history` answer 500 from now on. */
  failHistory(): void;
  /** What `POST /onart/stash` kept, by key: the engine's in-memory inputs. */
  stashed(): ReadonlyMap<string, Buffer>;
  /** Makes `POST /onart/take/<promptId>` pop `picture` (what `OnartSaveMemory` kept); calls queue in order. */
  keepPicture(promptId: string, picture: Buffer): void;
  /** Makes the next `POST /prompt` keep `picture` for its take, as a session graph's `OnartSaveMemory` would. */
  keepPictureForNextPrompt(picture: Buffer): void;
  /**
   * The prompt ignores `POST /queue { delete }` and `POST /interrupt` (a node that never checks the interrupt): it stays in
   * `GET /queue` until `finish`.
   */
  keepRunning(): { finish(): void };
  close(): Promise<void>;
}

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

/**
 * A preview frame as ComfyUI's `server.py` builds it for a client that asked for metadata:
 * `uint32 4`, `uint32 metadata length`, the metadata JSON (`image_type` and `prompt_id` among its keys), the image.
 */
export const previewFrame = (promptId: string, image: Buffer, type = 4): Buffer => {
  const metadata = Buffer.from(
    JSON.stringify({ node_id: '3', prompt_id: promptId, image_type: 'image/jpeg' }),
    'utf8',
  );
  const head = Buffer.alloc(8);
  head.writeUInt32BE(type, 0);
  head.writeUInt32BE(metadata.length, 4);
  return Buffer.concat([head, metadata, image]);
};

/** What a test can ask of the fake besides a replay: binary frames to send while a prompt runs. */
export interface FakeComfyOptions {
  /** Binary frames (see `previewFrame`) sent right before the recorded messages, given the prompt's id. */
  readonly binaryDuringRun?: (promptId: string) => readonly Buffer[];
  /**
   * The engine's door (`onart_ops/guard.py`): every request and the socket must carry this secret in
   * {@link ENGINE_SECRET_HEADER}, else a bare 401 and nothing recorded.
   */
  readonly secret?: string;
  /** How `POST /onart/skip` answers a prompt held by `interruptAfter` (`fake-comfy-skip.ts`); default: honoured at 2 of 4. */
  readonly skip?: FakeSkip;
  /** The devices `GET /system_stats` lists, the primary first (`fake-comfy-devices.ts`); default: none. */
  readonly devices?: readonly FakeDevice[];
  /** Whether `GET /object_info/OnartSkippable` names the pack's skip node, as an engine with the newer pack does (default: no). */
  readonly skipNode?: boolean;
}

/** The request's body: JSON parsed, or the raw bytes of an `application/octet-stream` post (a stashed picture). */
const readBody = async (request: IncomingMessage): Promise<unknown> => {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(chunk as Buffer);
  }
  const bytes = Buffer.concat(chunks);
  if (request.headers['content-type'] === 'application/octet-stream') {
    return bytes;
  }
  const text = bytes.toString('utf8');
  return text === '' ? undefined : (JSON.parse(text) as unknown);
};

/** Replaces the recorded ids with the ones this run uses, everywhere in a value. */
const rewrite = <T>(value: T, ids: Record<string, string>): T => {
  let text = JSON.stringify(value);
  for (const [from, to] of Object.entries(ids)) {
    text = text.replaceAll(from, to);
  }
  return JSON.parse(text) as T;
};

interface State {
  readonly fixture: ComfyFixture;
  readonly requests: FakeRequest[];
  readonly sockets: Map<string, Duplex>;
  promptId: string | undefined;
  clientId: string | undefined;
  pending: ComfyMessage[];
  /** True while the prompt is in the queue (running or pending). */
  active: boolean;
  connections: number;
  readonly clientMessages: string[];
  readonly options: FakeComfyOptions;
  /** The hold of the next `POST /prompt`: it tells `arrived`, then waits for `released`. */
  gate: { readonly released: Promise<void>; readonly arrive: () => void } | undefined;
  silentInterrupt: boolean;
  /** The quiet prompt and the held queue (`silentRun`, `holdQueue`). */
  readonly quiet: QuietState;
  /** `GET /history/<id>` and `POST /history` answer 500, as an engine that broke would. */
  historyFails: boolean;
  /** The prompt ignores the cancel calls (`keepRunning`). */
  deaf: boolean;
  /** The engine's in-memory inputs, by key (`POST /onart/stash`). */
  readonly stash: Map<string, Buffer>;
  /** The pictures a session prompt kept, by prompt id (`keepPicture`); a take pops the oldest. */
  readonly pictures: Map<string, Buffer[]>;
  /** The picture the next prompt keeps (`keepPictureForNextPrompt`). */
  nextPicture: Buffer | undefined;
}

const send = (state: State, messages: ComfyMessage[]): void => {
  const socket = state.clientId === undefined ? undefined : state.sockets.get(state.clientId);
  for (const message of messages) {
    socket?.write(textFrame(JSON.stringify(message)));
  }
};

/** The binary frames the test asked for (`binaryDuringRun`), to the client that posted the prompt. */
const sendBinary = (state: State, promptId: string): void => {
  const socket = state.sockets.get(state.clientId ?? '');
  state.options.binaryDuringRun?.(promptId).forEach((frame) => socket?.write(frameOf(0x82, frame)));
};

const ids = (state: State): Record<string, string> => ({
  [state.fixture.promptId]: state.promptId ?? state.fixture.promptId,
  [state.fixture.clientId]: state.clientId ?? state.fixture.clientId,
});

const json = (body: unknown, status = 200): { status: number; body: unknown } => ({ status, body });

const onPrompt = (state: State, body: unknown): { status: number; body: unknown } => {
  const request = body as { prompt_id?: string; client_id?: string };
  state.promptId = request.prompt_id;
  state.clientId = request.client_id;
  if (state.nextPicture !== undefined && request.prompt_id !== undefined) {
    state.pictures.set(request.prompt_id, [state.nextPicture]);
    state.nextPicture = undefined;
  }
  const { fixture } = state;
  if (fixture.prompt.status !== 200) {
    return json(rewrite(fixture.prompt.body, ids(state)), fixture.prompt.status);
  }
  const run = rewrite(fixture.run, ids(state));
  const cut = fixture.interruptAfter === null ? run.length : fixture.interruptAfter + 1;
  state.pending = run.slice(cut);
  state.active = true;
  deliverOrHold(state.quiet, () => {
    sendBinary(state, state.promptId ?? '');
    send(state, run.slice(0, cut));
    state.active = state.pending.length > 0;
  });
  return json(rewrite(fixture.prompt.body, ids(state)));
};

type Answer = ReturnType<typeof json>;

const ROUTES: Record<string, (state: State, body: unknown, query: URLSearchParams) => Answer> = {
  'GET /system_stats': (state) => json(systemStatsBody(state.options.devices)),
  'POST /prompt': onPrompt,
  'POST /interrupt': (state) => {
    if (state.deaf) {
      return json(undefined);
    }
    const rest = state.silentInterrupt ? [] : state.pending;
    state.pending = [];
    state.active = false;
    setImmediate(() => {
      send(state, rest);
    });
    return json(undefined);
  },
  'GET /queue': (state) =>
    json({
      queue_running: state.active && state.promptId !== undefined ? [[0, state.promptId, {}]] : [],
      queue_pending: [],
    }),
  'POST /onart/skip': (state, body) =>
    answerSkip(state, body, send.bind(undefined, state), state.options.skip),
  'GET /object_info/OnartSkippable': (state) => json(skipNodeInfo(state.options.skipNode)),
  'POST /queue': (state) => {
    state.active &&= state.deaf;
    return json(undefined);
  },
  'POST /free': () => json(undefined),
  'POST /history': (state) =>
    state.historyFails ? json({ error: 'broken' }, 500) : json(undefined),
  'POST /onart/forget-logs': () => json(undefined),
  'POST /onart/free': () => json(undefined),
  'POST /onart/stash': (state, body, query) => {
    state.stash.set(query.get('key') ?? '', body as Buffer);
    return json({ ok: true });
  },
  'POST /onart/forget-memory': (state, body) => {
    if ((body as { all?: unknown }).all === true) {
      state.pictures.clear();
      state.stash.clear();
      return json({ ok: true });
    }
    const { promptIds, keys } = body as { promptIds: string[]; keys: string[] };
    promptIds.forEach((promptId) => state.pictures.delete(promptId));
    keys.forEach((key) => state.stash.delete(key));
    return json({ ok: true });
  },
  'GET /onart/memory': () => json({ held: [], untracked: [], reservedBytes: 0, allocatedBytes: 0 }),
};

const route = (
  state: State,
  method: string,
  { path, query }: { path: string; query: URLSearchParams },
  body: unknown,
): Answer => {
  const handler = ROUTES[`${method} ${path}`];
  if (handler !== undefined) {
    return handler(state, body, query);
  }
  if (method === 'POST' && path.startsWith('/onart/take/')) {
    const picture = state.pictures.get(path.slice('/onart/take/'.length))?.shift();
    return picture === undefined
      ? json({ error: 'no picture' }, 404)
      : { status: 200, body: picture };
  }
  if (method === 'GET' && path.startsWith('/history/') && state.historyFails) {
    return json({ error: 'broken' }, 500);
  }
  if (method === 'GET' && path.startsWith('/history/')) {
    const wanted = path.slice('/history/'.length);
    return json(wanted === state.promptId ? rewrite(state.fixture.history, ids(state)) : {});
  }
  return json({ error: 'not found' }, 404);
};

/** The text of one masked client frame (RFC 6455 §5.3), short payloads only. */
const readClientText = (data: Buffer): string => {
  const length = data.readUInt8(1) & 0x7f;
  const mask = data.subarray(2, 6);
  const masked = data.subarray(6, 6 + length);
  return Buffer.from(masked.map((byte, at) => byte ^ mask.readUInt8(at % 4))).toString('utf8');
};

/** Whether the request carries the secret the fake demands (always, when it demands none). */
const authorized = (state: State, request: IncomingMessage): boolean =>
  state.options.secret === undefined ||
  request.headers[ENGINE_SECRET_HEADER] === state.options.secret;

const upgrade = (state: State, request: IncomingMessage, socket: Duplex): void => {
  if (!authorized(state, request)) {
    socket.end('HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\n\r\n');
    return;
  }
  const url = new URL(request.url ?? '/', 'http://fake');
  const key = request.headers['sec-websocket-key'];
  const clientId = url.searchParams.get('clientId');
  if (url.pathname !== '/ws' || typeof key !== 'string' || clientId === null) {
    socket.destroy();
    return;
  }
  const accept = createHash('sha1')
    .update(key + WS_GUID)
    .digest('base64');
  socket.write(
    `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
  );
  socket.on('data', (data: Buffer) => {
    const opcode = (data[0] ?? 0) & 0x0f;
    if (opcode === 0x8) {
      socket.end(Buffer.from([0x88, 0]));
    } else if (opcode === 0x1) {
      state.clientMessages.push(readClientText(data));
    }
  });
  socket.on('error', () => undefined);
  state.sockets.set(clientId, socket);
  state.connections += 1;
  const connect = rewrite(state.fixture.connect, { [state.fixture.clientId]: clientId });
  setImmediate(() => {
    for (const message of connect) {
      socket.write(textFrame(JSON.stringify(message)));
    }
  });
};

/** The fake's knobs a test turns: how the next prompt, the history, the cancel and the sockets behave. */
const knobsOf = (
  state: State,
): Pick<
  FakeComfy,
  | 'holdPrompt'
  | 'failHistory'
  | 'keepRunning'
  | 'silenceInterrupt'
  | 'dropSockets'
  | 'stashed'
  | 'keepPicture'
  | 'keepPictureForNextPrompt'
> => ({
  holdPrompt: () => {
    let release: () => void = () => undefined;
    let arrive: () => void = () => undefined;
    const released = new Promise<void>((done) => {
      release = done;
    });
    const arrived = new Promise<void>((done) => {
      arrive = done;
    });
    state.gate = { released, arrive };
    return { release, arrived };
  },
  failHistory: () => {
    state.historyFails = true;
  },
  stashed: () => state.stash,
  keepPicture: (promptId, picture) => {
    state.pictures.set(promptId, [...(state.pictures.get(promptId) ?? []), picture]);
  },
  keepPictureForNextPrompt: (picture) => {
    state.nextPicture = picture;
  },
  keepRunning: () => {
    state.deaf = true;
    return {
      finish: () => {
        state.deaf = false;
        state.active = false;
      },
    };
  },
  silenceInterrupt: () => {
    state.silentInterrupt = true;
  },
  dropSockets: () => {
    for (const socket of state.sockets.values()) {
      socket.destroy();
    }
    state.sockets.clear();
  },
});

/**
 * Starts a fake ComfyUI on 127.0.0.1 (a free port) that replays one recorded fixture: the
 * socket gets the recorded messages with this run's `prompt_id` and `client_id`; an
 * interrupted fixture holds its tail until `POST /interrupt`.
 */
export const startFakeComfy = async (
  fixture: ComfyFixture,
  options: FakeComfyOptions = {},
): Promise<FakeComfy> => {
  const state: State = {
    fixture,
    requests: [],
    sockets: new Map(),
    promptId: undefined,
    clientId: undefined,
    pending: [],
    active: false,
    connections: 0,
    clientMessages: [],
    options,
    gate: undefined,
    silentInterrupt: false,
    quiet: makeQuiet(),
    historyFails: false,
    deaf: false,
    stash: new Map(),
    pictures: new Map(),
    nextPicture: undefined,
  };
  const server: Server = createServer((request, response) => {
    if (!authorized(state, request)) {
      request.resume();
      response.writeHead(401, { 'content-length': 0 });
      response.end();
      return;
    }
    void readBody(request).then(async (body) => {
      const method = request.method ?? 'GET';
      const url = new URL(request.url ?? '/', 'http://fake');
      const path = url.pathname;
      state.requests.push({ method, path, body });
      const answer = route(state, method, { path, query: url.searchParams }, body);
      if (method === 'POST' && path === '/prompt') {
        const gate = state.gate;
        state.gate = undefined;
        gate?.arrive();
        await gate?.released;
      }
      await onQueueRead(state.quiet, method, path);
      if (Buffer.isBuffer(answer.body)) {
        response.writeHead(answer.status, { 'content-type': 'image/png' });
        response.end(answer.body);
        return;
      }
      response.writeHead(answer.status, { 'content-type': 'application/json' });
      response.end(answer.body === undefined ? '' : JSON.stringify(answer.body));
    });
  });
  server.on('upgrade', (request: IncomingMessage, socket: Duplex) => {
    upgrade(state, request, socket);
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return {
    port: (server.address() as AddressInfo).port,
    requests: state.requests,
    connections: () => state.connections,
    clientMessages: () => state.clientMessages,
    ...knobsOf(state),
    ...quietKnobs(state.quiet),
    close: () =>
      new Promise((done) => {
        for (const socket of state.sockets.values()) {
          socket.destroy();
        }
        server.close(() => {
          done();
        });
        server.closeAllConnections();
      }),
  };
};
