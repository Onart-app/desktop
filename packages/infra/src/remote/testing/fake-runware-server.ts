import {
  awaitTurn,
  newKeyedBook,
  readBody,
  sendJson,
  serveFake,
  bearerRoute,
} from './fake-http.ts';

import type { IncomingMessage, ServerResponse } from 'node:http';
import type { FakeBook, KeyedRequest } from './fake-http.ts';

/**
 * How the fake answers one task that draws, by its number from 1: `ok` a picture with `cost`; `status` an HTTP failure with an `errors`
 * list (402 no balance, 429 busy, 400 a bad parameter); `errors` the same list under a 200; `blank` a success that names no picture;
 * `hold` no answer until {@link FakeRunware.release}; `drop` a destroyed socket.
 */
export type FakeRunwareBehavior =
  | { readonly kind: 'ok'; readonly cost?: number }
  | { readonly kind: 'status'; readonly status: number }
  | { readonly kind: 'errors' | 'blank' | 'hold' | 'drop' };

/** One task that draws, as the fake saw it. */
export interface FakeRunwareCall {
  /** The task's fields as the studio sent them. */
  readonly fields: Record<string, unknown>;
}

/** One request the fake saw: what a test asserts a client did (and never did). */
export type FakeRunwareRequest = KeyedRequest;

/** What `startFakeRunware` takes. */
export interface FakeRunwareOptions {
  /** The keys the fake accepts (a wrong or missing one is refused); default `runware-test-key`. */
  readonly keys?: readonly string[];
  /** The behaviour of each task that draws, by its number from 1; default `ok`. */
  readonly behave?: (callNumber: number) => FakeRunwareBehavior;
}

/** A running fake of Runware's API. */
export interface FakeRunware {
  /** `http://127.0.0.1:<port>`: the address the client under test is given in place of the real one. */
  readonly baseUrl: string;
  /** The first key the fake accepts. */
  readonly key: string;
  /** Every request, in order (a picture's included). */
  readonly requests: FakeRunwareRequest[];
  /** Every task that draws, in order: how often the studio sent a paid call, and what. */
  readonly calls: FakeRunwareCall[];
  /** The key checks (`authentication` tasks) the fake answered. */
  readonly checks: () => number;
  /** Resolves once the n-th task that draws has arrived (from 1). */
  called(n: number): Promise<void>;
  /** Lets every task held by `hold` answer. */
  release(): void;
  close(): Promise<void>;
}

/** Everything one fake server keeps. */
interface FakeState extends FakeBook<FakeRunwareCall, FakeRunwareRequest> {
  readonly options: FakeRunwareOptions;
  readonly keys: readonly string[];
  checked: number;
}

/** The default cost a drawn picture answers, in dollars. */
const DEFAULT_COST = 0.0024;

/** Answers `status` with the `errors` list a task that failed has. */
const failure = (
  response: ServerResponse,
  status: number,
  task?: Record<string, unknown>,
): void => {
  sendJson(response, status, {
    errors: [
      {
        code: status === 401 ? 'invalidApiKey' : 'invalidParameter',
        message: status === 401 ? 'Invalid API key' : 'The task failed',
        taskType: task?.taskType,
        taskUUID: task?.taskUUID,
      },
    ],
  });
};

/** The cost a drawn picture answers: the behaviour's own, else the default. */
const costOf = (behavior: FakeRunwareBehavior): number =>
  (behavior.kind === 'ok' ? behavior.cost : undefined) ?? DEFAULT_COST;

/** Answers one task that draws as its number's behaviour says. */
const draw = async (
  state: FakeState,
  request: IncomingMessage,
  response: ServerResponse,
  task: Record<string, unknown>,
): Promise<void> => {
  const turn = await awaitTurn(state, request, { fields: task }, state.options.behave);
  if (turn === undefined) {
    return;
  }
  const { number, behavior } = turn;
  if (behavior.kind === 'status') {
    failure(response, behavior.status, task);
    return;
  }
  if (behavior.kind === 'errors') {
    failure(response, 200, task);
    return;
  }
  const picture =
    behavior.kind === 'blank' ? {} : { imageURL: `${state.base}/files/task-${String(number)}.png` };
  sendJson(response, 200, {
    data: [
      {
        taskType: 'imageInference',
        taskUUID: task.taskUUID,
        imageUUID: `image-${String(number)}`,
        ...picture,
        cost: costOf(behavior),
      },
    ],
  });
};

/** Answers the one task of a request by its type. */
const answerTask = async (
  state: FakeState,
  request: IncomingMessage,
  response: ServerResponse,
  task: Record<string, unknown>,
): Promise<void> => {
  if (task.taskType === 'authentication') {
    state.checked += 1;
    sendJson(response, 200, { data: [{ taskType: 'authentication' }] });
  } else if (task.taskType === 'imageInference') {
    await draw(state, request, response, task);
  } else {
    failure(response, 400, task);
  }
};

const route = bearerRoute(failure, async (state: FakeState, call, request, response) => {
  // the body is the array of tasks, which `readBody` parses as it parses any JSON
  const [task] = (await readBody(request)) as unknown as Record<string, unknown>[];
  if (call.method === 'POST' && call.url.pathname === '/v1' && task !== undefined) {
    await answerTask(state, request, response, task);
  } else {
    failure(response, 404);
  }
});

/**
 * A fake of Runware's API on a port of its own (never a real address): `POST /v1` takes the array of one task, answers an `imageInference`
 * as the picture's address and cost, an `authentication` as accepted, and any request without a key it holds as 401 with an `errors` list;
 * a picture is served under `/files/` with no key. It keeps a log of every request and every task that draws, so a test proves a paid
 * call was sent once and that the key rode in `Authorization` alone.
 */
export const startFakeRunware = async (options: FakeRunwareOptions = {}): Promise<FakeRunware> => {
  const state: FakeState = {
    ...(await newKeyedBook<FakeRunwareCall, FakeRunwareRequest, FakeRunwareOptions>(
      options,
      'runware-test-key',
    )),
    checked: 0,
  };
  const handle = await serveFake(state, route);
  return {
    ...handle,
    key: state.keys[0] ?? '',
    baseUrl: state.base,
    checks: () => state.checked,
  };
};
