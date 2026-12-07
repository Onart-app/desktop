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
 * How the fake answers one prediction POST, by its number from 1: `ok` a finished prediction in the POST's own answer (201), its output
 * a list of addresses or, with `shape: 'string'`, one; `polled` a prediction still running (`answer` 202 by default, or a 201 body that
 * says `processing`) that succeeds after `pending` reads; `ends` a prediction that ends as `failed`, `aborted` or `canceled` (with the
 * service's `error` line) after its first read; `status` an HTTP failure of the POST itself (401, 402, 422, 429, 5xx); `blank` a finished
 * prediction with no output; `hold` no answer until {@link FakeReplicate.release}; `drop` a destroyed socket.
 */
export type FakeReplicateBehavior =
  | { readonly kind: 'ok'; readonly shape?: 'array' | 'string' }
  | { readonly kind: 'polled'; readonly pending?: number; readonly answer?: 201 | 202 }
  | {
      readonly kind: 'ends';
      readonly status: 'failed' | 'aborted' | 'canceled';
      readonly error?: string;
    }
  | { readonly kind: 'status'; readonly status: number }
  | { readonly kind: 'blank' | 'hold' | 'drop' };

/** One prediction POST, as the fake saw it. */
export interface FakeReplicateCall {
  /** `<owner>/<name>` of the model the POST went to. */
  readonly model: string;
  /** The `input` of the body. */
  readonly input: Record<string, unknown>;
  /** The `Prefer` header. */
  readonly prefer: string | undefined;
}

/** One request the fake saw (its key from `authorization`): what a test asserts a client did (and never did). */
export type FakeReplicateRequest = KeyedRequest;

/** What `startFakeReplicate` takes. */
export interface FakeReplicateOptions {
  /** The tokens the fake accepts (a wrong or missing one is refused with 401); default `replicate-test-key`. */
  readonly keys?: readonly string[];
  /** The behaviour of each prediction POST, by its number from 1; default `ok`. */
  readonly behave?: (callNumber: number) => FakeReplicateBehavior;
}

/** A running fake of Replicate's API. */
export interface FakeReplicate {
  /** `http://127.0.0.1:<port>`: the address the client under test is given in place of the real one. */
  readonly baseUrl: string;
  /** The first token the fake accepts. */
  readonly key: string;
  /** Every request, in order (a picture's included: it names the headers that held the token). */
  readonly requests: FakeReplicateRequest[];
  /** Every prediction POST, in order: how often the studio sent a paid call, and what. */
  readonly calls: FakeReplicateCall[];
  /** The ids of the predictions the studio asked to cancel, in order. */
  readonly cancels: string[];
  /** The account checks the fake answered. */
  readonly checks: () => number;
  /** Resolves once the n-th prediction POST has arrived (from 1). */
  called(n: number): Promise<void>;
  /** Lets every POST held by `hold` answer. */
  release(): void;
  close(): Promise<void>;
}

/** What the fake keeps of a prediction it created: how it goes. */
interface Prediction {
  readonly behavior: FakeReplicateBehavior;
  readonly model: string;
  /** The reads of it so far. */
  polls: number;
  cancelled: boolean;
}

/** Everything one fake server keeps. */
interface FakeState extends FakeBook<FakeReplicateCall, FakeReplicateRequest> {
  readonly options: FakeReplicateOptions;
  readonly keys: readonly string[];
  readonly predictions: Map<string, Prediction>;
  readonly cancels: string[];
  checked: number;
}

/** Answers a failed status as the service does: a problem body with `title`, `detail` and `status`. */
const failure = (response: ServerResponse, status: number): void => {
  sendJson(response, status, {
    title: status === 401 ? 'Unauthenticated' : 'The call failed',
    detail:
      status === 401
        ? 'You did not pass a valid authentication token'
        : status === 422
          ? 'Input validation failed: width must be a multiple of 32'
          : 'The call failed',
    status,
  });
};

/** The prediction as the service shows it: its id, its status, the addresses to read and cancel it and, once it succeeded, its output. */
const shown = (
  state: FakeState,
  id: string,
  prediction: Prediction,
  status: string,
): Record<string, unknown> => {
  const address = `${state.base}/v1/predictions/${id}`;
  const file = `${state.base}/files/${id}.png`;
  const output =
    status !== 'succeeded' || prediction.behavior.kind === 'blank'
      ? null
      : prediction.behavior.kind === 'ok' && prediction.behavior.shape === 'string'
        ? file
        : [file];
  return {
    id,
    model: prediction.model,
    status,
    output,
    error: null,
    urls: { get: address, cancel: `${address}/cancel` },
  };
};

/** The prediction as it stands after `polls` reads: running words, then its end. */
const afterReads = (
  state: FakeState,
  id: string,
  prediction: Prediction,
): Record<string, unknown> => {
  const { behavior } = prediction;
  if (behavior.kind === 'ends') {
    return {
      ...shown(state, id, prediction, behavior.status),
      error: behavior.error ?? 'the model broke',
    };
  }
  const pending = behavior.kind === 'polled' ? (behavior.pending ?? 1) : 0;
  return prediction.polls <= pending
    ? shown(state, id, prediction, 'processing')
    : shown(state, id, prediction, 'succeeded');
};

/** Answers the prediction POST of a model as its number's behaviour says. */
const create = async (
  state: FakeState,
  request: IncomingMessage,
  response: ServerResponse,
  model: string,
): Promise<void> => {
  const body = await readBody(request);
  const input = (body.input ?? {}) as Record<string, unknown>;
  const turn = await awaitDrawTurn(
    state,
    { request, response, failure },
    { model, input, prefer: request.headers.prefer as string | undefined },
    state.options.behave,
  );
  if (turn === undefined) {
    return;
  }
  const { number, behavior } = turn;
  const id = `rep-pred-${String(number)}`;
  const prediction: Prediction = { behavior, model, polls: 0, cancelled: false };
  state.predictions.set(id, prediction);
  if (behavior.kind === 'polled') {
    const status = behavior.answer === 201 ? 'processing' : 'starting';
    sendJson(response, behavior.answer ?? 202, shown(state, id, prediction, status));
  } else if (behavior.kind === 'ends') {
    sendJson(response, 202, shown(state, id, prediction, 'starting'));
  } else {
    sendJson(response, 201, shown(state, id, prediction, 'succeeded'));
  }
};

/** The prediction `id` names, or `undefined` after answering 404. */
const found = (state: FakeState, id: string, response: ServerResponse): Prediction | undefined => {
  const prediction = state.predictions.get(id);
  if (prediction === undefined) {
    failure(response, 404);
  }
  return prediction;
};

/** Answers a read of a prediction. */
const read = (state: FakeState, id: string, response: ServerResponse): void => {
  const prediction = found(state, id, response);
  if (prediction === undefined) {
    return;
  }
  prediction.polls += 1;
  sendJson(
    response,
    200,
    prediction.cancelled
      ? shown(state, id, prediction, 'canceled')
      : afterReads(state, id, prediction),
  );
};

/** Answers the cancel of a prediction: it is logged, and a later read says `canceled`. */
const cancel = (state: FakeState, id: string, response: ServerResponse): void => {
  const prediction = found(state, id, response);
  if (prediction === undefined) {
    return;
  }
  prediction.cancelled = true;
  state.cancels.push(id);
  sendJson(response, 200, shown(state, id, prediction, 'canceled'));
};

/** Answers a request to a prediction's own address: its read (`GET`) or its cancel (`POST` to `…/cancel`). */
const onPrediction = (
  state: FakeState,
  call: { readonly method: string; readonly cancelling: boolean },
  id: string,
  response: ServerResponse,
): void => {
  if (call.method === 'GET' && !call.cancelling) {
    read(state, id, response);
  } else if (call.method === 'POST' && call.cancelling) {
    cancel(state, id, response);
  } else {
    failure(response, 404);
  }
};

const route = bearerRoute(failure, async (state: FakeState, call, request, response) => {
  const { pathname } = call.url;
  const model = /^\/v1\/models\/([^/]+\/[^/]+)\/predictions$/.exec(pathname)?.[1];
  const predictionId = /^\/v1\/predictions\/([^/]+)(\/cancel)?$/.exec(pathname);
  if (call.method === 'GET' && pathname === '/v1/account') {
    state.checked += 1;
    sendJson(response, 200, { type: 'user', username: 'fake', name: 'Fake' });
  } else if (call.method === 'POST' && model !== undefined) {
    await create(state, request, response, model);
  } else if (predictionId?.[1] !== undefined) {
    onPrediction(
      state,
      { method: call.method, cancelling: predictionId[2] !== undefined },
      predictionId[1],
      response,
    );
  } else {
    failure(response, 404);
  }
});

/**
 * A fake of Replicate's API on a port of its own (never a real address): `GET /v1/account` answers a token it holds,
 * `POST /v1/models/<owner>/<name>/predictions` a prediction (finished in the answer, or running and read at `GET /v1/predictions/<id>`),
 * `POST /v1/predictions/<id>/cancel` a cancel; a token it does not hold is refused with 401; a picture is served under `/files/`. It keeps
 * a log of every request, every prediction POST and every cancel, so a test proves a paid call was sent once and that the token rode in
 * `Authorization` alone.
 */
export const startFakeReplicate = async (
  options: FakeReplicateOptions = {},
): Promise<FakeReplicate> => {
  const state: FakeState = {
    ...(await newKeyedBook<FakeReplicateCall, FakeReplicateRequest, FakeReplicateOptions>(
      options,
      'replicate-test-key',
    )),
    predictions: new Map(),
    cancels: [],
    checked: 0,
  };
  const handle = await serveFake(state, route);
  return {
    ...handle,
    key: state.keys[0] ?? '',
    baseUrl: state.base,
    cancels: state.cancels,
    checks: () => state.checked,
  };
};
