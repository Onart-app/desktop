import { awaitTurn, newKeyedBook, sendJson, serveFake, throughBearerDoor } from './fake-http.ts';

import type { IncomingMessage, ServerResponse } from 'node:http';
import type { FakeBook, LoggedRequest } from './fake-http.ts';

/**
 * How the fake answers one call that draws, by its number from 1: `ok` a picture as base64, `url` a picture as an address, `blank` a
 * 200 that holds no picture, `error-body` a 200 whose body holds an error, `hold` no answer until {@link FakeOpenAiImages.release},
 * `drop` a destroyed socket, and the HTTP failures the studio tells apart: a status with an optional word of the service's own
 * (`insufficient_quota` answered 429, a moderation 400), and `redirect` a move (302, 307, 308) to `location`.
 */
export type FakeOpenAiImagesBehavior =
  | { readonly kind: 'ok' | 'url' | 'blank' | 'hold' | 'drop' | 'error-body' }
  | { readonly kind: 'status'; readonly status: number; readonly code?: string }
  | FakeRedirect;

/** A move of a request to another address: the status (302, 307, 308) and the `Location` it names. */
export interface FakeRedirect {
  readonly kind: 'redirect';
  readonly status: number;
  readonly location: string;
}

/** One call that draws, as the fake saw it. */
export interface FakeOpenAiImagesCall {
  /** `/images/generations` or `/images/edits`. */
  readonly path: string;
  /** The fields of the request: its JSON, or the text fields of a multipart body. */
  readonly fields: Record<string, unknown>;
  /** The names of the files a multipart body carried. */
  readonly files: readonly string[];
  /** The key the call carried, by the header it rode in. */
  readonly authorization: string | undefined;
}

/** One request the fake saw: what a test asserts a client did (and never did). */
export interface FakeOpenAiImagesRequest extends LoggedRequest {
  /** The names of the headers whose value holds a key: the key rides in `authorization` alone. */
  readonly keyedHeaders: readonly string[];
}

/** What `startFakeOpenAiImages` takes. */
export interface FakeOpenAiImagesOptions {
  /** The keys the fake accepts (a wrong or missing one is a 401); default `openai-images-test-key`. */
  readonly keys?: readonly string[];
  /** The behaviour of each call that draws, by its number from 1; default `ok`. */
  readonly behave?: (callNumber: number) => FakeOpenAiImagesBehavior;
  /** The ids `GET /v1/models` lists, in order (default none); `null` is a service with no list, which answers 404. A function is read at each request. */
  readonly models?: readonly string[] | null | (() => readonly string[] | null);
  /** `GET /v1/models` answers this move instead of its list. */
  readonly modelsRedirect?: FakeRedirect;
}

/** A running fake of a service on the OpenAI images wire. */
export interface FakeOpenAiImages {
  /** `http://127.0.0.1:<port>/v1`: the address the client under test is given in place of a service's own. */
  readonly baseUrl: string;
  /** The first key the fake accepts. */
  readonly key: string;
  /** Every request, in order (a picture's included). */
  readonly requests: FakeOpenAiImagesRequest[];
  /** Every call that draws, in order: how often the studio sent a paid call, and what. */
  readonly calls: FakeOpenAiImagesCall[];
  /** Resolves once the n-th call that draws has arrived (from 1). */
  called(n: number): Promise<void>;
  /** Lets every call held by `hold` answer. */
  release(): void;
  close(): Promise<void>;
}

/** The failure a status stands for, in the words the services use. */
const STATUS_WORDS: Readonly<Record<number, string>> = {
  400: 'Your request was rejected by the safety system',
  401: 'Incorrect API key provided',
  402: 'Insufficient credits',
  429: 'Rate limit reached',
  500: 'The server had an error',
  503: 'The engine is currently overloaded',
};

/** Everything one fake server keeps. */
interface FakeState extends FakeBook<FakeOpenAiImagesCall, FakeOpenAiImagesRequest> {
  readonly options: FakeOpenAiImagesOptions;
  readonly keys: readonly string[];
}

const failure = (response: ServerResponse, status: number, code?: string): void => {
  sendJson(response, status, {
    error: {
      message: STATUS_WORDS[status] ?? 'failed',
      type: 'error',
      ...(code === undefined ? {} : { code }),
    },
  });
};

/** Answers a move to another address, with no body. */
const moved = (response: ServerResponse, redirect: FakeRedirect): void => {
  response.writeHead(redirect.status, { location: redirect.location });
  response.end();
};

/** The text fields and the file names of a multipart body. */
const partsOf = (
  body: string,
  type: string,
): { fields: Record<string, unknown>; files: string[] } => {
  const boundary = /boundary=(?:"([^"]+)"|([^;]+))/.exec(type);
  const marker = `--${boundary?.[1] ?? boundary?.[2] ?? ''}`;
  const fields: Record<string, unknown> = {};
  const files: string[] = [];
  for (const part of body.split(marker).slice(1)) {
    const [head = '', ...rest] = part.split('\r\n\r\n');
    const name = /name="([^"]*)"/.exec(head)?.[1];
    const file = /filename="([^"]*)"/.exec(head)?.[1];
    if (name === undefined) {
      continue; // the closing marker
    }
    if (file === undefined) {
      fields[name] = rest.join('\r\n\r\n').replace(/\r\n$/, '');
    } else {
      files.push(file);
    }
  }
  return { fields, files };
};

/** The request's fields and file names: its JSON, or the parts of its multipart body. */
const readRequest = async (
  request: IncomingMessage,
): Promise<{ fields: Record<string, unknown>; files: string[] }> => {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(chunk as Buffer);
  }
  const bytes = Buffer.concat(chunks);
  const type = request.headers['content-type'] ?? '';
  if (type.startsWith('multipart/form-data')) {
    return partsOf(bytes.toString('latin1'), type);
  }
  const text = bytes.toString('utf8');
  return { fields: text === '' ? {} : (JSON.parse(text) as Record<string, unknown>), files: [] };
};

/** Answers a call that draws, as its number's behaviour says. */
const draw = async (
  state: FakeState,
  request: IncomingMessage,
  response: ServerResponse,
  path: string,
): Promise<void> => {
  const { fields, files } = await readRequest(request);
  const logged = { path, fields, files, authorization: request.headers.authorization };
  const turn = await awaitTurn(state, request, logged, state.options.behave);
  if (turn === undefined) {
    return;
  }
  const { number, behavior } = turn;
  if (behavior.kind === 'redirect') {
    moved(response, behavior);
    return;
  }
  if (behavior.kind === 'status') {
    failure(response, behavior.status, behavior.code);
    return;
  }
  if (behavior.kind === 'error-body') {
    failure(response, 200, 'content_policy_violation');
    return;
  }
  if (behavior.kind === 'blank') {
    response.setHeader('x-request-id', `req-${String(number)}`);
    sendJson(response, 200, { created: 1, data: [{}] });
    return;
  }
  const item =
    behavior.kind === 'url'
      ? { url: `${state.base}/files/call-${String(number)}.png` }
      : { b64_json: state.picture.toString('base64') };
  response.setHeader('x-request-id', `req-${String(number)}`);
  sendJson(response, 200, { created: 1, data: [item] });
};

/** Answers `GET /v1/models`: the move it is given, else the list, else a 404 for a service with no list. */
const listModels = (options: FakeOpenAiImagesOptions, response: ServerResponse): void => {
  if (options.modelsRedirect !== undefined) {
    moved(response, options.modelsRedirect);
    return;
  }
  const { models } = options;
  const listed = typeof models === 'function' ? models() : models;
  if (listed === null) {
    failure(response, 404);
    return;
  }
  sendJson(response, 200, {
    object: 'list',
    data: (listed ?? []).map((id) => ({ id, object: 'model' })),
  });
};

const route = async (
  state: FakeState,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> => {
  const call = throughBearerDoor(request, response, state, () => {
    failure(response, 401, 'invalid_api_key');
  });
  if (call === undefined) {
    return;
  }
  const { url, method } = call;
  const path = url.pathname.replace(/^\/v1/, '');
  if (method === 'POST' && (path === '/images/generations' || path === '/images/edits')) {
    await draw(state, request, response, path);
    return;
  }
  if (method === 'GET' && path === '/models') {
    listModels(state.options, response);
    return;
  }
  failure(response, 404);
};

/**
 * A fake of a service on the OpenAI images wire on a port of its own (never a real address): `POST /v1/images/generations` and
 * `POST /v1/images/edits`, in the shape OpenAI, Together and Recraft share, and `GET /v1/models` with the list a test gives. It keeps a log of every request and every drawing call, so a
 * test proves a paid call was sent once and that the key rode in the `Authorization` header alone.
 */
export const startFakeOpenAiImages = async (
  options: FakeOpenAiImagesOptions = {},
): Promise<FakeOpenAiImages> => {
  const state: FakeState = await newKeyedBook<
    FakeOpenAiImagesCall,
    FakeOpenAiImagesRequest,
    FakeOpenAiImagesOptions
  >(options, 'openai-images-test-key');
  const handle = await serveFake(state, route);
  return { ...handle, key: state.keys[0] ?? '', baseUrl: `${state.base}/v1` };
};
