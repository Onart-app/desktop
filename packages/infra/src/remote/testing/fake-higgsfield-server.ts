import {
  awaitDrawTurn,
  bearerRoute,
  newKeyedBook,
  readBody,
  sendJson,
  serveFake,
} from './fake-http.ts';

import type { IncomingMessage, ServerResponse } from 'node:http';
import type { FakeBook, KeyedRequest } from './fake-http.ts';

/**
 * How the fake answers one call that draws, by its number from 1: `ok` a request that is `queued` for `queued` reads (default 0), then
 * `in_progress` for `running` reads (default 1), then `completed` with a picture; `ends` a request that ends as `failed`, `nsfw` or
 * `canceled` (with the service's `error` line) after its first read; `status` an HTTP failure of the POST itself (401, 403, 429, 400, 422,
 * 5xx); `blank` a completed request with no picture; `hold` no answer until {@link FakeHiggsfield.release}; `drop` a destroyed socket.
 */
export type FakeHiggsfieldBehavior =
  | { readonly kind: 'ok'; readonly queued?: number; readonly running?: number }
  | {
      readonly kind: 'ends';
      readonly status: 'failed' | 'nsfw' | 'canceled';
      readonly error?: string;
    }
  | { readonly kind: 'status'; readonly status: number }
  | { readonly kind: 'blank' | 'hold' | 'drop' };

/** One call the fake saw that carries a model's body: the model's path (without the leading slash), the body and the idempotency key. */
export interface FakeHiggsfieldCall {
  readonly path: string;
  readonly body: Record<string, unknown>;
  readonly idempotencyKey: string | undefined;
}

/** One request the fake saw (its key from `authorization`): what a test asserts a client did (and never did). */
export type FakeHiggsfieldRequest = KeyedRequest;

/** What `startFakeHiggsfield` takes. */
export interface FakeHiggsfieldOptions {
  /** The keys the fake accepts, as `<Key ID>:<secret>` (a wrong or missing one is refused with 401); default `hf-id:hf-secret`. */
  readonly keys?: readonly string[];
  /** The price the fake quotes for every call, as the service writes it (default `0.094`). */
  readonly quote?: string;
  /** An HTTP status every price quote fails with, so no call is ever sent. */
  readonly quoteFails?: number;
  /** What a 403 says: `balance` (default) for an account with no credit, `key` for a key that is disabled. */
  readonly forbids?: 'balance' | 'key';
  /** Where the pictures are served from, when not the fake itself (another fake's address): the key must never ride there. */
  readonly pictureAt?: string;
  /** The behaviour of each call that draws, by its number from 1; default `ok`. */
  readonly behave?: (callNumber: number) => FakeHiggsfieldBehavior;
}

/** A running fake of Higgsfield's API. */
export interface FakeHiggsfield {
  /** `http://127.0.0.1:<port>`: the address the client under test is given in place of the real one. */
  readonly baseUrl: string;
  /** The first key the fake accepts. */
  readonly key: string;
  /** Every request, in order (a price quote's and a picture's included: it names the headers that held the key). */
  readonly requests: FakeHiggsfieldRequest[];
  /** Every call that draws, in order, price quotes left out: how often the studio sent a paid POST, and what. */
  readonly calls: FakeHiggsfieldCall[];
  /** Every price quote asked, in order. */
  readonly estimates: FakeHiggsfieldCall[];
  /** The ids of the requests the studio asked to cancel and the fake stopped, in order. */
  readonly cancels: string[];
  /** Resolves once the n-th call that draws has arrived (from 1). */
  called(n: number): Promise<void>;
  /** Lets every call held by `hold` answer. */
  release(): void;
  close(): Promise<void>;
}

/** What the fake keeps of a request it created: how it goes. */
interface Created {
  readonly behavior: FakeHiggsfieldBehavior;
  /** The reads of it so far. */
  polls: number;
  cancelled: boolean;
}

/** Everything one fake server keeps. */
interface FakeState extends FakeBook<FakeHiggsfieldCall, FakeHiggsfieldRequest> {
  readonly options: FakeHiggsfieldOptions;
  readonly keys: readonly string[];
  /** The word written before the key: `Key`. */
  readonly scheme: 'Key';
  readonly created: Map<string, Created>;
  readonly estimates: FakeHiggsfieldCall[];
  readonly cancels: string[];
}

/** Answers a failed status as the service does: `{ detail }`. */
const failureOf =
  (forbids: 'balance' | 'key' | undefined) =>
  (response: ServerResponse, status: number): void => {
    const details: Record<number, string> = {
      400: 'Invalid parameters: aspect_ratio is not allowed',
      401: 'Invalid credentials',
      403: forbids === 'key' ? 'The API key is disabled or expired' : 'Insufficient balance',
      422: 'Validation failed',
      429: 'account_queue_full',
    };
    sendJson(response, status, { detail: details[status] ?? 'Unexpected server error' });
  };

/** The request as the service shows it: its status, its handle's addresses and, once completed, its picture. */
const shown = (
  state: FakeState,
  id: string,
  created: Created,
  status: string,
): Record<string, unknown> => ({
  status,
  request_id: id,
  status_url: `${state.base}/requests/${id}/status`,
  cancel_url: `${state.base}/requests/${id}/cancel`,
  ...(status === 'completed' && created.behavior.kind !== 'blank'
    ? { images: [{ url: `${state.options.pictureAt ?? state.base}/files/${id}.png` }] }
    : {}),
  ...(created.behavior.kind === 'ends' && status === created.behavior.status
    ? { error: created.behavior.error ?? 'Generation failed' }
    : {}),
});

/** The status of a request after `polls` reads: queued words, running words, then its end. */
const statusAfterReads = (created: Created): string => {
  const { behavior, polls } = created;
  if (created.cancelled) {
    return 'canceled';
  }
  if (behavior.kind === 'ends') {
    return behavior.status;
  }
  const queued = behavior.kind === 'ok' ? (behavior.queued ?? 0) : 0;
  const running = behavior.kind === 'ok' ? (behavior.running ?? 1) : 1;
  if (polls <= queued) {
    return 'queued';
  }
  return polls <= queued + running ? 'in_progress' : 'completed';
};

/** Answers the paid POST of a model as its number's behaviour says: the handle of the request to read. */
const create = async (
  state: FakeState,
  request: IncomingMessage,
  response: ServerResponse,
  path: string,
): Promise<void> => {
  const turn = await awaitDrawTurn(
    state,
    { request, response, failure: failureOf(state.options.forbids) },
    {
      path,
      body: await readBody(request),
      idempotencyKey: request.headers['idempotency-key'] as string | undefined,
    },
    state.options.behave,
  );
  if (turn === undefined) {
    return;
  }
  const id = `hf-req-${String(turn.number)}`;
  const created: Created = { behavior: turn.behavior, polls: 0, cancelled: false };
  state.created.set(id, created);
  sendJson(response, 200, shown(state, id, created, 'queued'));
};

/** Answers a read of a request's status. */
const read = (state: FakeState, id: string, response: ServerResponse): void => {
  const created = state.created.get(id);
  if (created === undefined) {
    failureOf(state.options.forbids)(response, 404);
    return;
  }
  created.polls += 1;
  sendJson(response, 200, shown(state, id, created, statusAfterReads(created)));
};

/** Answers the cancel of a request: accepted (202, empty) while it is queued, refused (400) once it runs. */
const cancel = (state: FakeState, id: string, response: ServerResponse): void => {
  const created = state.created.get(id);
  if (created === undefined || statusAfterReads(created) !== 'queued') {
    failureOf(state.options.forbids)(response, 400);
    return;
  }
  created.cancelled = true;
  state.cancels.push(id);
  response.writeHead(202);
  response.end();
};

/** Answers a price quote: its price (`usd`), or the failure the options name. */
const quote = async (
  state: FakeState,
  request: IncomingMessage,
  response: ServerResponse,
  path: string,
): Promise<void> => {
  state.estimates.push({ path, body: await readBody(request), idempotencyKey: undefined });
  if (state.options.quoteFails === undefined) {
    sendJson(response, 200, { usd: state.options.quote ?? '0.094' });
  } else {
    failureOf(state.options.forbids)(response, state.options.quoteFails);
  }
};

/** Answers a call to the address of a request: its status read (`GET`) or its cancel (`POST`). */
const onRequest = (
  state: FakeState,
  call: { readonly method: string; readonly id: string; readonly cancelling: boolean },
  response: ServerResponse,
): void => {
  if (call.method === 'GET' && !call.cancelling) {
    read(state, call.id, response);
  } else if (call.method === 'POST' && call.cancelling) {
    cancel(state, call.id, response);
  } else {
    failureOf(state.options.forbids)(response, 404);
  }
};

const route = (options: FakeHiggsfieldOptions) =>
  bearerRoute(failureOf(options.forbids), async (state: FakeState, call, request, response) => {
    const { pathname } = call.url;
    const estimate = /^\/estimate\/(.+)$/.exec(pathname)?.[1];
    const requestPath = /^\/requests\/([^/]+)\/(status|cancel)$/.exec(pathname);
    if (call.method === 'POST' && estimate !== undefined) {
      await quote(state, request, response, estimate);
    } else if (requestPath?.[1] !== undefined) {
      onRequest(
        state,
        { method: call.method, id: requestPath[1], cancelling: requestPath[2] === 'cancel' },
        response,
      );
    } else if (call.method === 'POST' && pathname.length > 1) {
      await create(state, request, response, pathname.slice(1));
    } else {
      failureOf(state.options.forbids)(response, 404);
    }
  });

/**
 * A fake of Higgsfield's API on a port of its own (never a real address): `POST /estimate/<model path>` answers a price (`usd`),
 * `POST /<model path>` the handle of a request (`queued`, with its status and cancel addresses), `GET /requests/<id>/status` its queued
 * and running words and then its end, `POST /requests/<id>/cancel` a cancel (accepted only while queued); a key it does not hold is
 * refused with 401; a picture is served under `/files/`. It keeps a log of every request, every quote, every call that draws and every
 * cancel, so a test proves a paid call was sent once, after its quote, and that the key rode in `Authorization` alone.
 */
export const startFakeHiggsfield = async (
  options: FakeHiggsfieldOptions = {},
): Promise<FakeHiggsfield> => {
  const state: FakeState = {
    ...(await newKeyedBook<FakeHiggsfieldCall, FakeHiggsfieldRequest, FakeHiggsfieldOptions>(
      options,
      'hf-id:hf-secret',
    )),
    scheme: 'Key',
    created: new Map(),
    estimates: [],
    cancels: [],
  };
  const handle = await serveFake(state, route(options));
  return {
    ...handle,
    key: state.keys[0] ?? '',
    baseUrl: state.base,
    estimates: state.estimates,
    cancels: state.cancels,
  };
};
