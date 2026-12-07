import { createServer } from 'node:http';

import { expect } from 'vitest';

import { runCli } from '../program.ts';
import { promptTexts, WORKSPACE } from './fixtures.ts';

import type { CliEnvironment } from '../environment.ts';
import type { RunLauncher } from '../launcher-process.ts';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';

/** A handler of the fake studio's HTTP server. */
export type Handler = (request: IncomingMessage, response: ServerResponse) => void;

/** One call the fake studio answered: the procedure path and its decoded input. */
interface Call {
  readonly path: string;
  readonly input: unknown;
}

let server: Server | undefined;
/** Every request the fake studio saw, in order. */
export const seen: IncomingMessage[] = [];
/** Every routed call (`studioRoutes`), in order. */
const calls: Call[] = [];

/** Closes the fake studio and forgets what it saw; call it from `afterEach`. */
export async function stopFakeStudio(): Promise<void> {
  seen.length = 0;
  calls.length = 0;
  const current = server;
  server = undefined;
  if (current !== undefined) {
    current.closeAllConnections();
    await new Promise((resolve) => current.close(resolve));
  }
}

/** A tiny HTTP server on a free loopback port that answers like the oRPC RPC protocol. */
export async function fakeStudio(handler: Handler): Promise<string> {
  const current = createServer((request, response) => {
    seen.push(request);
    handler(request, response);
  });
  server = current;
  await new Promise<void>((resolve) => current.listen(0, '127.0.0.1', resolve));
  const address = current.address();
  if (address === null || typeof address === 'string') {
    throw new Error('no port');
  }
  return `http://127.0.0.1:${String(address.port)}`;
}

/**
 * A studio URL that refuses every connection: 9299 is in no port plan (the studio 9240, the engine 9241-9249, llama-server
 * 9250-9254, agent instances 9260-9289, claimed test ports from 9300) and port 0 hands out the ephemeral range, so no worker
 * can take it. Closing a fake and knocking on its old port can meet another worker's server that was given that port meanwhile.
 */
export const REFUSING_URL = 'http://127.0.0.1:9299';

/** Closes the listener only, so the next connection is refused (the studio "went away"). */
export async function closeListener(): Promise<void> {
  const current = server;
  server = undefined;
  if (current !== undefined) {
    await new Promise((resolve) => {
      current.close(resolve);
      current.closeAllConnections();
    });
  }
}

/**
 * Resolves once `check` holds, looking again every 10 ms. It has no limit of its own: a `onart` child or the fake studio
 * reaches the state however long a loaded PC takes, and one that never does is the hang the test's own limit ends.
 */
export async function until(check: () => boolean): Promise<void> {
  while (!check()) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

/** A handler answering every request with `json` in the RPC envelope. */
export function rpc(status: number, json: unknown): Handler {
  return (_request, response) => {
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ json, meta: [] }));
  };
}

/** A controllable event stream the fake studio serves at `/rpc/events`. */
export interface FakeEventStream {
  /** The handler: the stream at `/rpc/events`, `rest` for every other path. */
  readonly handler: Handler;
  /** Sends one event (the `data` of the oRPC envelope) to every open stream. */
  push(event: unknown): void;
  /** Ends every open stream, as a dropped connection does. */
  drop(): void;
  /** How many times a client opened the stream. */
  readonly opened: () => number;
}

/**
 * The oRPC event stream of the fake studio: `text/event-stream` with `data: {"json": event}`
 * messages, kept open until `drop()`. `rest` answers every other path.
 */
export function eventStream(rest: Handler): FakeEventStream {
  const open = new Set<ServerResponse>();
  let opened = 0;
  let id = 0;
  return {
    handler: (request, response) => {
      if (request.url !== '/rpc/events') {
        rest(request, response);
        return;
      }
      opened += 1;
      request.resume();
      response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
      response.flushHeaders();
      open.add(response);
      response.on('close', () => open.delete(response));
    },
    push: (event) => {
      id += 1;
      for (const response of open) {
        response.write(
          `event: message\ndata: ${JSON.stringify({ json: event })}\nid: ${String(id)}\n\n`,
        );
      }
    },
    drop: () => {
      for (const response of open) {
        response.end();
      }
      open.clear();
    },
    opened: () => opened,
  };
}

/** What a route answers when it is a typed `AppError` instead of a result. */
export const appError = (code: string, status: number, message: string) => ({
  status,
  json: { defined: true, code, status, message },
});

type Route = (input: unknown, call: number) => unknown;

/** One part of a multipart body: its form field, the file name when it is a file, and its content. */
interface Part {
  readonly field: string;
  readonly filename: string | undefined;
  readonly content: Buffer;
}

/** The parts of a `multipart/form-data` body; bytes are read as latin1 so that a part's size is its byte count. */
function multipartParts(body: Buffer, contentType: string): Part[] {
  const boundary = /boundary=(?:"([^"]+)"|([^;]+))/.exec(contentType);
  const mark = `--${boundary?.[1] ?? boundary?.[2] ?? ''}`;
  return body
    .toString('latin1')
    .split(mark)
    .slice(1, -1)
    .map((chunk) => {
      const [head = '', ...rest] = chunk.replace(/^\r\n/, '').split('\r\n\r\n');
      const content = Buffer.from(rest.join('\r\n\r\n').replace(/\r\n$/, ''), 'latin1');
      return {
        field: /name="([^"]*)"/.exec(head)?.[1] ?? '',
        filename: /filename="([^"]*)"/.exec(head)?.[1],
        content,
      };
    });
}

/**
 * The input of an RPC call: the JSON body's `json`, or for a multipart body (a call with files) the `data` part's `json` with
 * `files` standing for the uploaded files as `{ name, size }`, in order.
 */
function decodeBody(body: Buffer, contentType: string | undefined): unknown {
  if (body.length === 0) {
    return undefined;
  }
  if (contentType?.startsWith('multipart/form-data') !== true) {
    return (JSON.parse(body.toString()) as { json?: unknown }).json;
  }
  const parts = multipartParts(body, contentType);
  const data = parts.find((part) => part.field === 'data')?.content.toString('utf8') ?? '{}';
  return {
    ...((JSON.parse(data) as { json?: Record<string, unknown> }).json ?? {}),
    files: parts
      .filter((part) => part.filename !== undefined)
      .map((part) => ({ name: part.filename, size: part.content.length })),
  };
}

/**
 * A fake studio with one function per procedure path (`/rpc/jobs/list`); a route returns the
 * result, or `appError(…)` for a typed failure. `call` counts that route's calls from 1. A studio with no saved
 * profiles answers `profiles.list`, and one with no models `models.list`, unless a route says otherwise (every `--profile` looks at the first).
 */
export function studioRoutes(given: Readonly<Record<string, Route>>): Handler {
  const routes: Readonly<Record<string, Route>> = {
    '/rpc/profiles/list': () => [],
    // every run with no `--mode` reads the model's modes: a studio with no models describes none (the conventional names stand)
    '/rpc/models/list': () => [],
    // every `project list` names the workspaces too
    '/rpc/workspaces/list': () => [WORKSPACE],
    // an area run reads the switches of its project's prompt profile: the shipped ones answer unless a test says otherwise
    '/rpc/settings/prompts': () => promptTexts(),
    ...given,
  };
  const counts = new Map<string, number>();
  const answer = (request: IncomingMessage, response: ServerResponse, body: Buffer): void => {
    const path = request.url ?? '';
    const input = decodeBody(body, request.headers['content-type']);
    calls.push({ path, input });
    const route = routes[path];
    if (route === undefined) {
      rpc(404, { defined: false, code: 'NOT_FOUND', status: 404, message: path })(
        request,
        response,
      );
      return;
    }
    const count = (counts.get(path) ?? 0) + 1;
    counts.set(path, count);
    const result = route(input, count);
    if (typeof result === 'object' && result !== null && 'status' in result && 'json' in result) {
      rpc(result.status as number, result.json)(request, response);
      return;
    }
    rpc(200, result)(request, response);
  };
  return (request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
    });
    request.on('end', () => {
      answer(request, response, Buffer.concat(chunks));
    });
  };
}

/** `onart`'s `extra` for a test that runs a `--wait-timeout 1` out: that second lasts 20 ms, not a real second. */
export const QUICK_SECOND = { secondMs: 20 } satisfies Partial<CliEnvironment>;

/** `onart` with `QUICK_SECOND`: for a test that runs a `--wait-timeout 1` out. */
export const genQuick = (
  argv: string[],
  env: Record<string, string | undefined>,
): Promise<GenRun> => gen(argv, env, undefined, QUICK_SECOND);

/** The inputs a route received, in order. */
export const inputsOf = (path: string): unknown[] =>
  calls.filter((call) => call.path === path).map((call) => call.input);

/** What `onart` printed and how it ended. */
export interface GenRun {
  readonly exitCode: number;
  readonly json: Record<string, unknown>;
  readonly stderr: string;
}

/**
 * Runs `onart` in-process with `--full` (the whole answers a command gave before it had a short one) and checks the output
 * contract on every run: stdout is exactly one JSON object. `extra` adds or overrides environment fields (`dataDir`,
 * `readStdin`, …).
 */
export function gen(
  argv: string[],
  env: Record<string, string | undefined> = {},
  launcher?: RunLauncher,
  extra: Partial<CliEnvironment> = {},
): Promise<GenRun> {
  return genShort(['--full', ...argv], env, launcher, extra);
}

/** `onart` as an agent runs it: the default, short answers. */
export async function genShort(
  argv: string[],
  env: Record<string, string | undefined> = {},
  launcher?: RunLauncher,
  extra: Partial<CliEnvironment> = {},
): Promise<GenRun> {
  let stdout = '';
  let stderr = '';
  const exitCode = await runCli(argv, {
    env,
    ...(launcher && { launcher }),
    cwd: 'E:\\MyStudio',
    pollMs: 10,
    ...extra,
    stdout: (text) => (stdout += text),
    stderr: (text) => (stderr += text),
  });
  expect(stdout.endsWith('\n')).toBe(true);
  expect(stdout.trimEnd().split('\n')).toHaveLength(1);
  return { exitCode, json: JSON.parse(stdout) as Record<string, unknown>, stderr };
}
