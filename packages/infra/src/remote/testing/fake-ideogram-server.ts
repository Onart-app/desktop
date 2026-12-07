import {
  awaitTurn,
  keyedRoute,
  newKeyedBook,
  readForm,
  sendJson,
  serveFake,
  serveFile,
} from './fake-http.ts';

import type { IncomingMessage, ServerResponse } from 'node:http';
import type { FakeBook, KeyedCallRequest, ReadForm } from './fake-http.ts';

/**
 * How the fake answers one call that draws, by its number from 1: `ok` a completed generation after `pending` reads that say `pending`
 * (default 1); `failed` a generation that ends as `failed` with a reason; `unsafe` a completed generation whose picture the filter held
 * back; `status` an HTTP failure of the POST itself (402 no credit, 422 a prompt that fails the safety check, 429 busy), with the
 * `reject_reason` the service names; `hold` no answer until {@link FakeIdeogram.release}; `drop` a destroyed socket.
 */
export type FakeIdeogramBehavior =
  | { readonly kind: 'ok'; readonly pending?: number }
  | { readonly kind: 'failed'; readonly reason: string }
  | { readonly kind: 'unsafe' }
  | { readonly kind: 'status'; readonly status: number; readonly reject?: string }
  | { readonly kind: 'hold' | 'drop' };

/** One call that draws, as the fake saw it. */
export interface FakeIdeogramCall {
  /** `/v2/image/<path>`. */
  readonly path: string;
  /** The text fields of the multipart body. */
  readonly fields: Record<string, string>;
  /** The files of the multipart body: the field, the name and the size of each. */
  readonly files: ReadForm['files'];
}

/** One request the fake saw (its key from `api-key`): what a test asserts a client did (and never did). */
export type FakeIdeogramRequest = KeyedCallRequest;

/** What `startFakeIdeogram` takes. */
export interface FakeIdeogramOptions {
  /** The keys the fake accepts (a wrong or missing one is refused); default `ideogram-test-key`. */
  readonly keys?: readonly string[];
  /** The status a refused key is answered with, 401 or 403 (default 401). */
  readonly refusal?: 401 | 403;
  /** The price the fake quotes for a call, in millionths of a dollar (default 60 000: six cents). */
  readonly quote?: number;
  /** An HTTP status every price quote fails with, so no call is ever sent. */
  readonly quoteFails?: number;
  /** The behaviour of each call that draws, by its number from 1; default `ok`. */
  readonly behave?: (callNumber: number) => FakeIdeogramBehavior;
}

/** A running fake of Ideogram's API. */
export interface FakeIdeogram {
  /** `http://127.0.0.1:<port>`: the address the client under test is given in place of the real one. */
  readonly baseUrl: string;
  /** The first key the fake accepts. */
  readonly key: string;
  /** Every request, in order (a picture's and a price quote's included: a quote is a POST with the query `?dry_run=true`). */
  readonly requests: FakeIdeogramRequest[];
  /** Every call that draws, in order, price quotes left out: how often the studio sent a paid POST, and what. */
  readonly calls: FakeIdeogramCall[];
  /** Resolves once the n-th call that draws has arrived (from 1). */
  called(n: number): Promise<void>;
  /** Lets every call held by `hold` answer. */
  release(): void;
  close(): Promise<void>;
}

/** What the fake keeps of a call it answered: how its generation goes. */
interface Job {
  readonly behavior: FakeIdeogramBehavior;
  /** The reads of its generation so far. */
  polls: number;
}

/** Everything one fake server keeps. */
interface FakeState extends FakeBook<FakeIdeogramCall, FakeIdeogramRequest> {
  readonly options: FakeIdeogramOptions;
  readonly keys: readonly string[];
  readonly jobs: Map<string, Job>;
}

/** Answers a failed status as the service does: `{ error, reject_reason }`. */
const failure = (response: ServerResponse, status: number, reject?: string): void => {
  sendJson(response, status, {
    error: status === 401 ? 'Invalid API key' : 'The call failed',
    ...(reject === undefined ? {} : { reject_reason: reject }),
  });
};

/** Answers a price quote as the service does (`price_quote`). */
const quote = (state: FakeState, response: ServerResponse, path: string): void => {
  if (state.options.quoteFails !== undefined) {
    failure(response, state.options.quoteFails);
    return;
  }
  const micros = state.options.quote ?? 60_000;
  sendJson(response, 200, {
    object: 'price_quote',
    billing_identifier: path,
    quantity: 1,
    usd_micros: micros,
    credit_millis: micros / 10,
    qualifier: 'exact',
    upper_bound_usd_micros: micros,
  });
};

/** Answers the paid POST of a call that draws as its number's behaviour says: the id of the generation to read. */
const draw = async (
  state: FakeState,
  request: IncomingMessage,
  response: ServerResponse,
  path: string,
): Promise<void> => {
  const form = await readForm(request);
  const turn = await awaitTurn(state, request, { path, ...form }, state.options.behave);
  if (turn === undefined) {
    return;
  }
  const { number, behavior } = turn;
  if (behavior.kind === 'status') {
    failure(response, behavior.status, behavior.reject);
    return;
  }
  const id = `ideo-gen-${String(number)}`;
  state.jobs.set(id, { behavior, polls: 0 });
  sendJson(response, 200, { generation_kind: 'sampling', generation_id: id, seed: 7 });
};

/** The generation as it stands after `polls` reads: pending words, then its end. */
const generation = (state: FakeState, id: string, job: Job): Record<string, unknown> => {
  const { behavior } = job;
  if (behavior.kind === 'failed') {
    return { status: 'failed', failure_reason: behavior.reason };
  }
  if (job.polls <= (behavior.kind === 'ok' ? (behavior.pending ?? 1) : 1)) {
    return { status: 'pending' };
  }
  const safe = behavior.kind !== 'unsafe';
  return {
    status: 'completed',
    response_type: 'image',
    data: [
      {
        prompt: 'a yellow coin',
        resolution: '1024x1024',
        is_image_safe: safe,
        seed: 7,
        url: safe ? `${state.base}/files/${id}.png` : '',
      },
    ],
  };
};

/** Answers a read of a generation. */
const read = (state: FakeState, id: string, response: ServerResponse): void => {
  const job = state.jobs.get(id);
  if (job === undefined) {
    failure(response, 404);
    return;
  }
  job.polls += 1;
  sendJson(response, 200, generation(state, id, job));
};

/** The path of an endpoint that draws: `/v2/image/<generate|precise-edit>/<model>`. */
const DRAW_PATH = /^\/v2\/image\/((?:generate|precise-edit)\/[^/]+)$/;

/** Answers a request that carried a key the fake holds. */
const keyed = async (
  state: FakeState,
  call: { url: URL; method: string },
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> => {
  const { pathname, searchParams } = call.url;
  const path = DRAW_PATH.exec(pathname)?.[1];
  const generationId = /^\/v2\/generations\/([^/]+)$/.exec(pathname)?.[1];
  if (call.method === 'POST' && path !== undefined && searchParams.get('dry_run') === 'true') {
    quote(state, response, path);
  } else if (call.method === 'POST' && path !== undefined) {
    await draw(state, request, response, path);
  } else if (call.method === 'GET' && generationId !== undefined) {
    read(state, decodeURIComponent(generationId), response);
  } else {
    failure(response, 404);
  }
};

const route = keyedRoute<FakeState>('api-key', {
  // the picture lives at an address of its own, fetched with no key
  open: serveFile,
  keyed,
  refuse: (state, response) => {
    failure(response, state.options.refusal ?? 401);
  },
});

/**
 * A fake of Ideogram's API on a port of its own (never a real address): `POST /v2/image/<generate|precise-edit>/<model>?dry_run=true`
 * answers a price quote, the same POST an id of a generation, `GET /v2/generations/<id>` its pending words and then a completed
 * generation with a picture at an address under `/files/`; a key it does not hold is refused. It keeps a log of every request and every
 * call that draws, so a test proves a paid POST was sent once, after its quote, and that the key rode in `api-key` alone.
 */
export const startFakeIdeogram = async (
  options: FakeIdeogramOptions = {},
): Promise<FakeIdeogram> => {
  const state: FakeState = {
    ...(await newKeyedBook<FakeIdeogramCall, FakeIdeogramRequest, FakeIdeogramOptions>(
      options,
      'ideogram-test-key',
    )),
    jobs: new Map(),
  };
  const handle = await serveFake(state, route);
  return { ...handle, key: state.keys[0] ?? '', baseUrl: state.base };
};
