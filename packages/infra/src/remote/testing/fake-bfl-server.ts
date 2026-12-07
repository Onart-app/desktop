import {
  awaitDrawTurn,
  keyedRoute,
  newKeyedBook,
  readBody,
  sendJson,
  serveFake,
} from './fake-http.ts';

import type { IncomingMessage, ServerResponse } from 'node:http';
import type { FakeBook, FakeCall, KeyedCallRequest } from './fake-http.ts';

/**
 * How the fake answers one call that draws, by its number from 1: `ok` a result after `pending` reads that say `Pending` (default 1),
 * the first `failPolls` of the reads failing with a 500; `ended` a result that ends as `status` (`Request Moderated`, `Error`, …);
 * `status` an HTTP failure of the POST itself (402 no credit, 422 a bad request, 429 busy); `hold` no answer until
 * {@link FakeBfl.release}; `drop` a destroyed socket.
 */
export type FakeBflBehavior =
  | {
      readonly kind: 'ok';
      readonly pending?: number;
      readonly failPolls?: number;
      /** The credits the submit and the ready result answer as `cost` (default 3). */
      readonly cost?: number;
    }
  | { readonly kind: 'ended'; readonly status: string }
  | { readonly kind: 'status'; readonly status: number }
  | { readonly kind: 'hold' | 'drop' };

/** One call that draws, as the fake saw it. */
export interface FakeBflCall {
  /** `/v1/<endpoint>`. */
  readonly path: string;
  /** The JSON body of the POST. */
  readonly fields: Record<string, unknown>;
}

/** One request the fake saw (its key from `x-key`): what a test asserts a client did (and never did). */
export type FakeBflRequest = KeyedCallRequest;

/** What `startFakeBfl` takes. */
export interface FakeBflOptions {
  /** The keys the fake accepts (a wrong or missing one is refused); default `bfl-test-key`. */
  readonly keys?: readonly string[];
  /** The status a refused key is answered with, 401 or 403 (default 403). */
  readonly refusal?: 401 | 403;
  /** The credits `GET /v1/credits` answers (default 100). */
  readonly credits?: number;
  /** The behaviour of each call that draws, by its number from 1; default `ok`. */
  readonly behave?: (callNumber: number) => FakeBflBehavior;
}

/** A running fake of Black Forest Labs' API. */
export interface FakeBfl {
  /** `http://127.0.0.1:<port>`: the address the client under test is given in place of the real one. */
  readonly baseUrl: string;
  /** The first key the fake accepts. */
  readonly key: string;
  /** Every request, in order (a picture's included). */
  readonly requests: FakeBflRequest[];
  /** Every call that draws, in order: how often the studio sent a paid POST, and what. */
  readonly calls: FakeBflCall[];
  /** Resolves once the n-th call that draws has arrived (from 1). */
  called(n: number): Promise<void>;
  /** Lets every call held by `hold` answer. */
  release(): void;
  close(): Promise<void>;
}

/** The words the service answers a failed status with. */
const STATUS_WORDS: Readonly<Record<number, string>> = {
  402: 'Insufficient credits',
  403: 'Not authenticated',
  429: 'Too many requests',
  500: 'Internal error',
};

/** What the fake keeps of a call it answers: how its result goes. */
interface Job {
  readonly behavior: FakeBflBehavior;
  /** The reads of its result so far. */
  polls: number;
}

/** Everything one fake server keeps. */
interface FakeState extends FakeBook<FakeBflCall, FakeBflRequest> {
  readonly options: FakeBflOptions;
  readonly keys: readonly string[];
  readonly jobs: Map<string, Job>;
  /** How many requests the fake had seen when it last answered a result as ready: the sample's address lives for the next one alone. */
  readyAfter: number;
}

const failure = (response: ServerResponse, status: number): void => {
  const detail =
    status === 422
      ? [{ loc: ['body', 'prompt'], msg: 'Field required', type: 'missing' }]
      : STATUS_WORDS[status];
  sendJson(response, status, { detail: detail ?? 'failed' });
};

/** The credits a call's answers name as its cost. */
const creditsOf = (behavior: FakeBflBehavior): number =>
  (behavior.kind === 'ok' ? behavior.cost : undefined) ?? 3;

/** Answers the POST of a call that draws as its number's behaviour says. */
const draw = async (
  state: FakeState,
  request: IncomingMessage,
  response: ServerResponse,
  path: string,
): Promise<void> => {
  const turn = await awaitDrawTurn(
    state,
    { request, response, failure },
    { path, fields: await readBody(request) },
    state.options.behave,
  );
  if (turn === undefined) {
    return;
  }
  const { number, behavior } = turn;
  const id = `bfl-req-${String(number)}`;
  state.jobs.set(id, { behavior, polls: 0 });
  sendJson(response, 200, {
    id,
    polling_url: `${state.base}/v1/get_result?id=${id}`,
    cost: creditsOf(behavior),
    input_mp: 0,
    output_mp: 1,
  });
};

/** Answers a read of a call's result: its pending words, then its end. */
const result = (state: FakeState, id: string | null, response: ServerResponse): void => {
  const job = id === null ? undefined : state.jobs.get(id);
  if (job === undefined) {
    sendJson(response, 200, { id, status: 'Task not found' });
    return;
  }
  job.polls += 1;
  const { behavior } = job;
  if (behavior.kind === 'ended') {
    sendJson(response, 200, { id, status: behavior.status });
    return;
  }
  const failPolls = behavior.kind === 'ok' ? (behavior.failPolls ?? 0) : 0;
  if (job.polls <= failPolls) {
    failure(response, 500);
    return;
  }
  if (job.polls - failPolls <= (behavior.kind === 'ok' ? (behavior.pending ?? 1) : 1)) {
    sendJson(response, 200, { id, status: 'Pending', progress: 0.5 });
    return;
  }
  state.readyAfter = state.requests.length;
  sendJson(response, 200, {
    id,
    status: 'Ready',
    cost: creditsOf(behavior),
    result: { sample: `${state.base}/files/${String(id)}.png` },
  });
};

/** Answers a request for the sample: it lives for the very next request, as a real one lives minutes, so a client that waits is answered 404. */
const sample = (state: FakeState, response: ServerResponse): void => {
  if (state.requests.length === state.readyAfter + 1) {
    response.writeHead(200, { 'content-type': 'image/png' });
    response.end(state.picture);
  } else {
    sendJson(response, 404, { detail: 'The sample has expired' });
  }
};

/** Answers a request that carried a key the fake holds. */
const keyed = async (
  state: FakeState,
  call: FakeCall,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> => {
  const { pathname, searchParams } = call.url;
  if (call.method === 'POST' && pathname.startsWith('/v1/flux-')) {
    await draw(state, request, response, pathname);
  } else if (call.method === 'GET' && pathname === '/v1/get_result') {
    result(state, searchParams.get('id'), response);
  } else if (call.method === 'GET' && pathname === '/v1/credits') {
    sendJson(response, 200, { credits: state.options.credits ?? 100 });
  } else {
    failure(response, 404);
  }
};

const route = keyedRoute<FakeState>('x-key', {
  // the sample lives at an address of its own, fetched with no key
  open: (state, call, response) => {
    if (call.isFile) sample(state, response);
    return call.isFile;
  },
  keyed,
  refuse: (state, response) => {
    failure(response, state.options.refusal ?? 403);
  },
});

/**
 * A fake of Black Forest Labs' API on a port of its own (never a real address): `POST /v1/flux-*` answers an id and a `polling_url`,
 * `GET /v1/get_result` the result's words and then a sample at an address that lives for the next request alone, and `GET /v1/credits`
 * the account's credits; a key it does not hold is refused. It keeps a log of every request and every call that draws, so a test proves a
 * paid POST was sent once and that the key rode in `x-key` alone.
 */
export const startFakeBfl = async (options: FakeBflOptions = {}): Promise<FakeBfl> => {
  const state: FakeState = {
    ...(await newKeyedBook<FakeBflCall, FakeBflRequest, FakeBflOptions>(options, 'bfl-test-key')),
    jobs: new Map(),
    readyAfter: -1,
  };
  const handle = await serveFake(state, route);
  return { ...handle, key: state.keys[0] ?? '', baseUrl: state.base };
};
