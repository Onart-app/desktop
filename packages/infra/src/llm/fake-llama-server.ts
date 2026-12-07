// A fake llama-server for tests: a plain Node script, run as `node fake-llama-server.ts <args>`
// with the real server's arguments (`-m`, `--mmproj`, `--alias`, `--host`, `--port`, `-c`, ...) plus the `--fake-*` flags
// below. It never loads a model and never touches the GPU. Only erasable TypeScript: Node runs it as it is.
//
//   GET  /health                503 until `--fake-load-until-file`'s file exists (at once without it), then 200 {status: 'ok'}
//   GET  /v1/models             the alias as the one model
//   POST /v1/chat/completions   answers with `--fake-reply`, or the request body as JSON text; `echo` carries the
//                               body and the argv (an extra field a client ignores); a picture without --mmproj is a
//                               400 with llama-server's own words
//   GET  /fake/requests         every chat body received, in order
//   GET  /fake/argv             the arguments the process was started with
//   POST /fake/crash            ends the process at once with code 139
//
//   --fake-load-until-file PATH /health says 503 until that file exists (a test's signal instead of a clock)
//   --fake-fail oom|arch|load|mmproj   prints that failure's words to stderr and exits 1 after 50 ms
//   --fake-chat-delay-ms N      each chat answer waits N ms
//   --fake-chat-status N        each chat answer is an error with this HTTP status
//   --fake-reply TEXT           the chat answer's text
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';

import { readArgs, sendJson } from '../engine/fake-script.ts';

import type { IncomingMessage, ServerResponse } from 'node:http';

/** What llama-server prints for each failure the studio tells apart. */
const FAILURES: Record<string, string> = {
  oom: 'ggml_backend_cuda_buffer_type_alloc_buffer: allocating 9000.00 MiB on device 0: cudaMalloc failed: out of memory',
  arch: "llama_model_load: error loading model: error loading model architecture: unknown model architecture: 'fakearch'",
  load: 'llama_model_load_from_file_impl: failed to load model',
  mmproj: 'clip_model_loader: failed to load mmproj: clip init error',
};

const argv = process.argv.slice(2);

const { valueOf, numberOf } = readArgs(argv);

const host = valueOf('--host') ?? '127.0.0.1';
const port = numberOf('--port', 0);
const alias = valueOf('--alias') ?? 'fake-llama';
const hasProjector = valueOf('--mmproj') !== undefined;
const loadUntilFile = valueOf('--fake-load-until-file');
const chatDelayMs = numberOf('--fake-chat-delay-ms', 0);
const chatStatus = numberOf('--fake-chat-status', 200);
const reply = valueOf('--fake-reply');
const requests: unknown[] = [];

const error = (response: ServerResponse, status: number, message: string): void => {
  sendJson(response, status, { error: { code: status, message, type: 'invalid_request_error' } });
};

const bodyOf = async (request: IncomingMessage): Promise<unknown> => {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(chunk as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  } catch {
    return undefined;
  }
};

/** Whether a chat body carries a picture (an `image_url` part in some message). */
const hasPicture = (body: unknown): boolean => JSON.stringify(body ?? null).includes('"image_url"');

/** The error a chat request is answered with, or `undefined` when it gets an answer. */
const chatError = (body: unknown): { status: number; message: string } | undefined => {
  if (chatStatus !== 200) {
    return {
      status: chatStatus,
      message: `fake llama-server: answering ${String(chatStatus)} on request`,
    };
  }
  return hasPicture(body) && !hasProjector
    ? {
        status: 400,
        message:
          'image input is not supported - hint: if this is unexpected, you may need to provide the mmproj',
      }
    : undefined;
};

const chat = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
  const body = await bodyOf(request);
  requests.push(body);
  if (chatDelayMs > 0) {
    await new Promise((done) => setTimeout(done, chatDelayMs));
  }
  const refusal = chatError(body);
  if (refusal !== undefined) {
    error(response, refusal.status, refusal.message);
    return;
  }
  sendJson(response, 200, {
    id: 'chatcmpl-fake',
    object: 'chat.completion',
    model: alias,
    choices: [
      {
        index: 0,
        finish_reason: 'stop',
        message: { role: 'assistant', content: reply ?? JSON.stringify(body) },
      },
    ],
    echo: { request: body, argv },
  });
};

type Handler = (request: IncomingMessage, response: ServerResponse) => void | Promise<void>;

/** The routes, by `<METHOD> <path>`. */
const ROUTES: Record<string, Handler> = {
  'GET /health': (_request, response) => {
    if (loadUntilFile === undefined || existsSync(loadUntilFile)) {
      sendJson(response, 200, { status: 'ok' });
    } else {
      error(response, 503, 'Loading model');
    }
  },
  'GET /v1/models': (_request, response) => {
    sendJson(response, 200, { object: 'list', data: [{ id: alias, object: 'model' }] });
  },
  'POST /v1/chat/completions': chat,
  'GET /fake/requests': (_request, response) => {
    sendJson(response, 200, requests);
  },
  'GET /fake/argv': (_request, response) => {
    sendJson(response, 200, argv);
  },
  'POST /fake/crash': () => {
    process.exit(139);
  },
};

const route = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
  const { pathname } = new URL(String(request.url), 'http://localhost');
  const handler = ROUTES[`${String(request.method)} ${pathname}`];
  if (handler === undefined) {
    error(response, 404, 'not found');
  } else {
    await handler(request, response);
  }
};

const failure = valueOf('--fake-fail');
if (failure !== undefined) {
  process.stderr.write(`${FAILURES[failure] ?? 'fake llama-server: failed'}\n`);
  setTimeout(() => process.exit(1), 50);
} else {
  const server = createServer((request, response) => {
    route(request, response).catch((cause: unknown) => {
      error(response, 500, cause instanceof Error ? cause.message : String(cause));
    });
  });
  server.once('error', () => {
    process.stderr.write(
      `couldn't bind HTTP server socket, hostname: ${host}, port: ${String(port)}\n`,
    );
    process.exit(1);
  });
  server.listen(port, host, () => {
    process.stdout.write(`main: server is listening on http://${host}:${String(port)}\n`);
  });
  process.once('SIGTERM', () => process.exit(0));
}
