import { makeSampleImage } from '../../files/sample-images.ts';
import { callOf, listenFake, readBody, sendJson } from './fake-http.ts';

import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';

/**
 * How the fake answers one request, set per submit. `ok` completes after `polls` reads of `IN_PROGRESS`; the rest are the
 * failures the studio tells apart (`PROVIDER_FAILURE_REASONS`), each in the shape the provider documents:
 * - `auth`: 401 `{ detail }` on the submit; `balance`: 403 of a locked account; `rate-limit`: 429 `{ request_id: null, error }`;
 * - `unreachable`: 503 on the submit; `drop`: the socket is destroyed on the submit (no answer at all);
 * - `refused`: the request completes, the output flags the picture (`has_nsfw_concepts`) and holds a black one;
 *   `content`: the result is 422 `content_policy_violation`; `other`: the result is 422 of a plain validation error;
 * - `hold`: the request stays `IN_PROGRESS` until {@link FakeFal.release}.
 */
export type FakeFalBehavior =
  | { readonly kind: 'ok'; readonly seed?: number; readonly polls?: number }
  | { readonly kind: 'auth' | 'balance' | 'rate-limit' | 'unreachable' | 'drop' }
  | { readonly kind: 'refused' | 'content' | 'other' }
  | { readonly kind: 'hold'; readonly seed?: number };

/**
 * What the fake's price list says, read at every price read: a price per endpoint with the unit the provider names (`image` by default,
 * `megapixels` for a provider that bills by size), or `fail` for a list that cannot be read (503).
 */
export type FakeFalPrices =
  Readonly<Record<string, { readonly unitPrice: number; readonly unit?: string }>> | 'fail';

/** The fake's price list when a test names none: fal's flux/dev at 0.025 an image. */
const DEFAULT_PRICES: FakeFalPrices = { 'fal-ai/flux/dev': { unitPrice: 0.025 } };

/** One request the fake saw: what a test asserts a client did (and never did). */
export interface FakeFalRequest {
  readonly method: string;
  readonly path: string;
  /** The `Authorization` header as it came; undefined for the picture (the CDN gets no key). */
  readonly authorization: string | undefined;
}

/** A submit the fake accepted or refused: the model it was sent to and the input it carried. */
export interface FakeFalSubmit {
  readonly endpoint: string;
  readonly input: Record<string, unknown>;
}

/** What `startFakeFal` takes. */
export interface FakeFalOptions {
  /** The key the fake accepts (a wrong or missing one is a 401); default `fal-test-key`. */
  readonly key?: string;
  /** The behaviour of each submit, by its number from 1; default `ok`. */
  readonly behave?: (submitNumber: number) => FakeFalBehavior;
  /** The first N reads of a request's status are cut off (the socket destroyed): the client's read retry. */
  readonly dropStatusReads?: number;
  /** The first N reads of a request's status are answered 502 (a proxy's passing fault). */
  readonly failStatusReads?: number;
  /** Every submit is taken and logged but answered only after {@link FakeFal.answerSubmits}. */
  readonly holdSubmit?: boolean;
  /** The price list `GET /v1/models/pricing` answers, read at each call (default: flux/dev at 0.025 an image). */
  readonly prices?: () => FakeFalPrices;
}

/** A running fake of fal's queue API and CDN. */
export interface FakeFal {
  /** `http://127.0.0.1:<port>`: the queue API's address for the client under test. */
  readonly baseUrl: string;
  /** The key the fake accepts. */
  readonly key: string;
  /** Every request, in order (the picture's included). */
  readonly requests: FakeFalRequest[];
  /** Every submit, in order: how often the studio sent a paid call, and what. */
  readonly submits: FakeFalSubmit[];
  /** The request ids the studio asked to cancel, in order. */
  readonly cancelled: string[];
  /** Resolves once the n-th submit has arrived (from 1). */
  submitted(n: number): Promise<void>;
  /** Lets every request held by `hold` complete. */
  release(): void;
  /** Answers the submits held by `holdSubmit` (and every later one at once). */
  answerSubmits(): void;
  close(): Promise<void>;
}

const SEED = 4242;

/** A request's state in the fake. */
interface Tracked {
  readonly id: string;
  readonly behavior: FakeFalBehavior;
  readonly input: Record<string, unknown>;
  polls: number;
}

/** The submit's failure, when the behaviour is one that fails there. */
const submitFailure = (
  behavior: FakeFalBehavior,
): { readonly status: number; readonly body: unknown } | undefined => {
  switch (behavior.kind) {
    case 'auth':
      return {
        status: 401,
        body: { detail: 'Invalid or missing credentials', type: 'rejected_key' },
      };
    case 'balance':
      return { status: 403, body: { detail: 'User is locked. Reason: Exhausted balance.' } };
    case 'rate-limit':
      return { status: 429, body: { request_id: null, error: 'Too many requests, slow down' } };
    case 'unreachable':
      return { status: 503, body: { detail: 'Service unavailable' } };
    default:
      return undefined;
  }
};

/** Everything one fake server keeps: the options, the log and the requests it tracks. */
interface FakeState {
  readonly options: FakeFalOptions;
  readonly key: string;
  readonly requests: FakeFalRequest[];
  readonly submits: FakeFalSubmit[];
  readonly cancelled: string[];
  readonly tracked: Map<string, Tracked>;
  readonly arrivals: (() => void)[];
  readonly pictures: { readonly normal: Buffer; readonly black: Buffer };
  base: string;
  released: boolean;
  droppedReads: number;
  failedReads: number;
  /** Settles once the submits may be answered. */
  readonly submitGate: Promise<void>;
  openSubmitGate: () => void;
}

const urlsOf = (state: FakeState, id: string) => ({
  request_id: id,
  response_url: `${state.base}/fal-ai/flux/requests/${id}`,
  status_url: `${state.base}/fal-ai/flux/requests/${id}/status`,
  cancel_url: `${state.base}/fal-ai/flux/requests/${id}/cancel`,
});

const submit = async (
  state: FakeState,
  request: IncomingMessage,
  response: ServerResponse,
  endpoint: string,
): Promise<void> => {
  const input = await readBody(request);
  state.submits.push({ endpoint, input });
  const number = state.submits.length;
  state.arrivals[number - 1]?.();
  await state.submitGate;
  const behavior = state.options.behave?.(number) ?? { kind: 'ok' };
  if (behavior.kind === 'drop') {
    request.socket.destroy();
    return;
  }
  const failure = submitFailure(behavior);
  if (failure !== undefined) {
    sendJson(response, failure.status, failure.body);
    return;
  }
  const id = `req-${String(number)}`;
  state.tracked.set(id, { id, behavior, input, polls: 0 });
  sendJson(response, 200, { status: 'IN_QUEUE', queue_position: 0, ...urlsOf(state, id) });
};

/** Whether a request still waits: held until `release`, or an `ok` request that has `polls` reads left. */
const isWaiting = (state: FakeState, one: Tracked): boolean =>
  one.behavior.kind === 'hold'
    ? !state.released
    : one.behavior.kind === 'ok' && one.polls < (one.behavior.polls ?? 0);

const status = (state: FakeState, response: ServerResponse, one: Tracked): void => {
  const waiting = isWaiting(state, one);
  one.polls += 1;
  if (waiting) {
    sendJson(response, 202, { status: 'IN_PROGRESS', ...urlsOf(state, one.id) });
    return;
  }
  sendJson(response, 200, {
    status: 'COMPLETED',
    ...urlsOf(state, one.id),
    metrics: { inference_time: 1.5 },
  });
};

/** The seed the provider reports: the one a test scripted, else the one it was sent, else its own draw. */
const seedOf = (one: Tracked): number => {
  const scripted = 'seed' in one.behavior ? one.behavior.seed : undefined;
  const sent = one.input.seed;
  return scripted ?? (typeof sent === 'number' ? sent : SEED);
};

const result = (state: FakeState, response: ServerResponse, one: Tracked): void => {
  const { kind } = one.behavior;
  if (kind === 'content') {
    sendJson(response, 422, {
      detail: [
        {
          loc: ['body', 'prompt'],
          msg: 'Flagged by a content checker',
          type: 'content_policy_violation',
        },
      ],
    });
    return;
  }
  if (kind === 'other') {
    sendJson(response, 422, {
      detail: [
        { loc: ['body', 'image_size'], msg: 'Input should be a valid enum value', type: 'enum' },
      ],
    });
    return;
  }
  const flagged = kind === 'refused';
  sendJson(response, 200, {
    images: [
      {
        url: `${state.base}/files/${one.id}${flagged ? '-black' : ''}.jpg`,
        width: 64,
        height: 48,
        content_type: 'image/jpeg',
      },
    ],
    timings: {},
    seed: seedOf(one),
    has_nsfw_concepts: [flagged],
  });
};

const cancel = (state: FakeState, response: ServerResponse, one: Tracked): void => {
  state.cancelled.push(one.id);
  const queued = one.polls === 0;
  sendJson(response, queued ? 200 : 202, { status: queued ? 'OK' : 'CANCELLATION_REQUESTED' });
};

/** Answers one request to a path of a tracked request: its status, its cancel or its result. */
const answerTracked = (
  state: FakeState,
  call: { method: string; part: string | undefined; socket: Duplex },
  response: ServerResponse,
  one: Tracked,
): void => {
  if (call.part === '/cancel' && call.method === 'PUT') {
    cancel(state, response, one);
  } else if (call.part === '/status' && state.droppedReads < (state.options.dropStatusReads ?? 0)) {
    state.droppedReads += 1;
    call.socket.destroy();
  } else if (call.part === '/status' && state.failedReads < (state.options.failStatusReads ?? 0)) {
    state.failedReads += 1;
    sendJson(response, 502, { detail: 'Bad gateway' });
  } else if (call.part === '/status') {
    status(state, response, one);
  } else {
    result(state, response, one);
  }
};

/** `GET /v1/models/pricing?endpoint_id=a,b`: the listed endpoints the fake prices, in the shape the platform API documents. */
const pricing = (state: FakeState, response: ServerResponse, url: URL): void => {
  const list = state.options.prices?.() ?? DEFAULT_PRICES;
  if (list === 'fail') {
    sendJson(response, 503, { detail: 'Service unavailable' });
    return;
  }
  const asked = (url.searchParams.get('endpoint_id') ?? '').split(',');
  sendJson(response, 200, {
    prices: asked.flatMap((endpoint) => {
      const one = list[endpoint];
      return one === undefined
        ? []
        : [
            {
              endpoint_id: endpoint,
              unit_price: one.unitPrice,
              unit: one.unit ?? 'image',
              currency: 'USD',
            },
          ];
    }),
    next_cursor: null,
    has_more: false,
  });
};

/** Answers a read or a cancel that carries the key: the price list, or a path of a request the fake tracks (else 404). */
const answerRead = (
  state: FakeState,
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
): void => {
  const method = request.method ?? 'GET';
  if (method === 'GET' && url.pathname === '/v1/models/pricing') {
    pricing(state, response, url);
    return;
  }
  const match = /^\/fal-ai\/flux\/requests\/([^/]+)(\/status|\/cancel)?$/.exec(url.pathname);
  const one = match?.[1] === undefined ? undefined : state.tracked.get(match[1]);
  if (one === undefined) {
    sendJson(response, 404, { status: 'NOT_FOUND' });
    return;
  }
  answerTracked(state, { method, part: match?.[2], socket: request.socket }, response, one);
};

const route = async (
  state: FakeState,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> => {
  const { url, method, isFile, authorization, logged } = callOf(request);
  state.requests.push(logged);
  if (isFile) {
    response.writeHead(200, { 'content-type': 'image/jpeg' });
    response.end(url.pathname.includes('-black') ? state.pictures.black : state.pictures.normal);
    return;
  }
  if (authorization !== `Key ${state.key}`) {
    sendJson(response, 401, { detail: 'Invalid or missing credentials', type: 'rejected_key' });
    return;
  }
  if (method === 'POST') {
    await submit(state, request, response, url.pathname.slice(1));
    return;
  }
  answerRead(state, request, response, url);
};

/**
 * A fake of fal's queue API and its CDN on a port of its own (never the real address): submit, status, result, cancel and the
 * picture's URL, in the shapes the provider documents (status and result URLs name only the owner and the app, as the real ones do).
 * It keeps a log of every request and every submit, so a test proves a paid call was sent once.
 */
export const startFakeFal = async (options: FakeFalOptions = {}): Promise<FakeFal> => {
  const opener = { open: (): void => undefined };
  const state: FakeState = {
    options,
    key: options.key ?? 'fal-test-key',
    requests: [],
    submits: [],
    cancelled: [],
    tracked: new Map(),
    arrivals: [],
    pictures: {
      normal: await makeSampleImage({ format: 'jpeg', width: 64, height: 48 }),
      black: await makeSampleImage({ format: 'jpeg', width: 64, height: 48, seed: 0 }),
    },
    base: '',
    released: false,
    droppedReads: 0,
    failedReads: 0,
    submitGate: new Promise<void>((resolve) => {
      opener.open = resolve;
    }),
    openSubmitGate: () => {
      opener.open();
    },
  };
  if (options.holdSubmit !== true) {
    state.openSubmitGate();
  }
  const listening = await listenFake((request, response) => route(state, request, response));
  state.base = listening.base;
  return {
    baseUrl: state.base,
    key: state.key,
    requests: state.requests,
    submits: state.submits,
    cancelled: state.cancelled,
    submitted: (n) =>
      state.submits.length >= n
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            state.arrivals[n - 1] = resolve;
          }),
    release: () => {
      state.released = true;
    },
    answerSubmits: state.openSubmitGate,
    close: listening.close,
  };
};
