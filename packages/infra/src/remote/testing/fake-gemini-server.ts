import {
  awaitTurn,
  newKeyedBook,
  readBody,
  sendJson,
  serveFake,
  throughKeyedDoor,
} from './fake-http.ts';

import type { IncomingMessage, ServerResponse } from 'node:http';
import type { FakeBook, KeyedCallRequest } from './fake-http.ts';

/**
 * How the fake answers one call that draws, by its number from 1: `ok` a picture; `ended` a candidate that ends as `finishReason` with no
 * picture (`IMAGE_SAFETY`, `NO_IMAGE`, …); `blocked` a prompt the service blocked (`blockReason`); `empty` a success with no picture part;
 * `status` an HTTP failure (429 busy, 400 a bad request, 503 down); `hold` no answer until {@link FakeGemini.release}; `drop` a destroyed socket.
 */
export type FakeGeminiBehavior =
  | { readonly kind: 'ok' | 'empty' | 'hold' | 'drop' }
  | { readonly kind: 'ended'; readonly finishReason: string }
  | { readonly kind: 'blocked'; readonly blockReason: string }
  | { readonly kind: 'status'; readonly status: number };

/** One call that draws, as the fake saw it. */
export interface FakeGeminiCall {
  /** The model the path names (`gemini-3-pro-image`). */
  readonly model: string;
  /** The JSON body of the POST. */
  readonly fields: Record<string, unknown>;
}

/** One request the fake saw (its key from `x-goog-api-key`): what a test asserts a client did (and never did). */
export type FakeGeminiRequest = KeyedCallRequest;

/** What `startFakeGemini` takes. */
export interface FakeGeminiOptions {
  /** The keys the fake accepts (a wrong or missing one is refused); default `gemini-test-key`. */
  readonly keys?: readonly string[];
  /** The status a refused key is answered with: 400 naming `API_KEY_INVALID`, 401 or 403 (default 403). */
  readonly refusal?: 400 | 401 | 403;
  /** The behaviour of each call that draws, by its number from 1; default `ok`. */
  readonly behave?: (callNumber: number) => FakeGeminiBehavior;
}

/** A running fake of Google's Gemini API. */
export interface FakeGemini {
  /** `http://127.0.0.1:<port>`: the address the client under test is given in place of the real one. */
  readonly baseUrl: string;
  /** The first key the fake accepts. */
  readonly key: string;
  /** Every request, in order. */
  readonly requests: FakeGeminiRequest[];
  /** Every call that draws, in order: how often the studio sent a paid POST, and what. */
  readonly calls: FakeGeminiCall[];
  /** Resolves once the n-th call that draws has arrived (from 1). */
  called(n: number): Promise<void>;
  /** Lets every call held by `hold` answer. */
  release(): void;
  close(): Promise<void>;
}

/** The words (`status`) the service answers a failed HTTP status with, as Google's error body names them. */
const STATUS_WORDS: Readonly<Record<number, string>> = {
  400: 'INVALID_ARGUMENT',
  403: 'PERMISSION_DENIED',
  408: 'DEADLINE_EXCEEDED',
  429: 'RESOURCE_EXHAUSTED',
  500: 'INTERNAL',
  503: 'UNAVAILABLE',
};

/** Everything one fake server keeps. */
interface FakeState extends FakeBook<FakeGeminiCall, FakeGeminiRequest> {
  readonly options: FakeGeminiOptions;
  readonly keys: readonly string[];
}

/** Answers a failed status as Google's error body does: `{ error: { code, message, status } }`. */
const failure = (response: ServerResponse, status: number, reason?: string): void => {
  sendJson(response, status, {
    error: {
      code: status,
      message: reason === 'API_KEY_INVALID' ? 'API key not valid.' : 'The call failed.',
      status: STATUS_WORDS[status] ?? 'UNKNOWN',
      ...(reason === undefined ? {} : { details: [{ reason }] }),
    },
  });
};

/** The answer of a call that draws, as its behaviour says: a candidate with a picture part, or none. */
const answerOf = (state: FakeState, behavior: FakeGeminiBehavior): Record<string, unknown> => {
  if (behavior.kind === 'blocked') {
    return { promptFeedback: { blockReason: behavior.blockReason } };
  }
  const picture = {
    inlineData: { mimeType: 'image/png', data: state.picture.toString('base64') },
  };
  if (behavior.kind === 'ended') {
    return { candidates: [{ finishReason: behavior.finishReason, content: { parts: [] } }] };
  }
  return {
    responseId: 'gemini-resp-1',
    candidates: [
      {
        finishReason: 'STOP',
        content: {
          role: 'model',
          parts: [{ text: 'here it is' }, ...(behavior.kind === 'empty' ? [] : [picture])],
        },
      },
    ],
  };
};

/** Answers the POST of a call that draws as its number's behaviour says. */
const draw = async (
  state: FakeState,
  request: IncomingMessage,
  response: ServerResponse,
  model: string,
): Promise<void> => {
  const turn = await awaitTurn(
    state,
    request,
    { model, fields: await readBody(request) },
    state.options.behave,
  );
  if (turn === undefined) {
    return;
  }
  if (turn.behavior.kind === 'status') {
    failure(response, turn.behavior.status);
    return;
  }
  sendJson(response, 200, answerOf(state, turn.behavior));
};

/** The path that draws: `/v1beta/models/<model>:generateContent`, the model captured. */
const DRAW_PATH = /^\/v1beta\/models\/([^/:]+):generateContent$/;

/** Takes a request through the fake's door: the draw and the model list answer a key the fake holds, any other key is refused. */
const route = (
  state: FakeState,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> =>
  throughKeyedDoor(request, state, {
    header: 'x-goog-api-key',
    keyed: async (call) => {
      const { pathname } = call.url;
      const model = DRAW_PATH.exec(pathname)?.[1];
      if (call.method === 'POST' && model !== undefined) {
        await draw(state, request, response, decodeURIComponent(model));
      } else if (call.method === 'GET' && pathname === '/v1beta/models') {
        sendJson(response, 200, { models: [{ name: 'models/gemini-3-pro-image' }] });
      } else {
        failure(response, 404);
      }
    },
    refuse: () => {
      const refusal = state.options.refusal ?? 403;
      failure(response, refusal, refusal === 400 ? 'API_KEY_INVALID' : undefined);
    },
  });

/**
 * A fake of Google's Gemini API on a port of its own (never a real address): `POST /v1beta/models/<model>:generateContent` answers a
 * candidate with an inline picture (or the failure a behaviour names), and `GET /v1beta/models` the list the key check reads; a key it
 * does not hold is refused. It keeps a log of every request (its query string too) and every call that draws, so a test proves a paid
 * POST was sent once and that the key rode in `x-goog-api-key` alone.
 */
export const startFakeGemini = async (options: FakeGeminiOptions = {}): Promise<FakeGemini> => {
  const state: FakeState = await newKeyedBook<FakeGeminiCall, FakeGeminiRequest, FakeGeminiOptions>(
    options,
    'gemini-test-key',
  );
  const handle = await serveFake(state, route);
  return { ...handle, key: state.keys[0] ?? '', baseUrl: state.base };
};
