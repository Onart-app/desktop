import {
  awaitTurn,
  bookHandle,
  listenFake,
  logRequest,
  newFakeBook,
  readBody,
  sendJson,
  serveFile,
} from './fake-http.ts';

import type { IncomingMessage, ServerResponse } from 'node:http';
import type { FakeBook, FakeCall, LoggedRequest } from './fake-http.ts';

/** One price entry of an endpoint, in the shape OpenRouter's image API documents. */
export interface FakeOpenRouterPrice {
  readonly billable: string;
  readonly unit: 'image' | 'megapixel' | 'token' | 'request';
  readonly cost_usd: number;
  /** What the entry is for beside the default: a resolution tier (`1k`), a quality, a surcharge's name. */
  readonly variant?: string;
}

/** One image model the fake lists: its id, what its parameter list offers and what its endpoint bills. */
export interface FakeOpenRouterModel {
  readonly id: string;
  readonly name?: string;
  /** The `aspect_ratio` values; absent: the model takes none. */
  readonly aspectRatios?: readonly string[];
  /** The `resolution` values; absent: the model takes none. */
  readonly resolutions?: readonly string[];
  /** The `input_references` range: how many reference pictures a request may send (`min` of 1 or more: it needs one); absent: none. */
  readonly references?: { readonly min: number; readonly max: number };
  /** Whether the model takes a `seed` (default no). */
  readonly seed?: boolean;
  /** What the model outputs (default `image`). */
  readonly output?: 'image' | 'text';
  /** What the model takes as input (default `text`). */
  readonly input?: 'text' | 'image';
  /** The endpoint's price entries (default: none, so the model has no price). */
  readonly pricing?: readonly FakeOpenRouterPrice[];
}

/** The models the fake lists when a test names none: one per megapixel, one per picture and three the studio must not list. */
const DEFAULT_FAKE_OPENROUTER_MODELS: readonly FakeOpenRouterModel[] = [
  {
    id: 'black-forest-labs/flux.2-pro',
    name: 'FLUX.2 Pro',
    aspectRatios: ['1:1', '16:9', '9:16', 'auto'],
    resolutions: ['1K', '2K'],
    seed: true,
    pricing: [
      { billable: 'output_image', unit: 'megapixel', cost_usd: 0.03 },
      { billable: 'input_image', unit: 'megapixel', cost_usd: 0.015 },
    ],
  },
  {
    id: 'bytedance-seed/seedream-5-0-pro',
    name: 'Seedream 5.0 Pro',
    pricing: [{ billable: 'output_image', unit: 'image', cost_usd: 0.003 }],
  },
  {
    id: 'openai/gpt-image-2',
    name: 'GPT Image 2',
    aspectRatios: ['1:1', '3:2'],
    pricing: [{ billable: 'output_image', unit: 'token', cost_usd: 0.00003 }],
  },
  { id: 'acme/text-only', name: 'Text only', output: 'text' },
  {
    id: 'acme/image-in-only',
    name: 'Image in only',
    input: 'image',
    pricing: [{ billable: 'output_image', unit: 'image', cost_usd: 0.01 }],
  },
];

/**
 * Two models as OpenRouter's real answers hold them (trimmed from a keyless read of its listing): FLUX 3 Image, priced per picture at
 * each resolution tier and taking up to ten references, and Krea K3 Edit, which needs one to eight references, bills a flat price with a
 * dearer 2K tier, a price per input picture and a per-request surcharge. A test names them in `models` beside the defaults it wants.
 */
export const REAL_FAKE_OPENROUTER_MODELS: readonly FakeOpenRouterModel[] = [
  {
    id: 'black-forest-labs/flux-3-image',
    name: 'Black Forest Labs: FLUX 3 Image',
    aspectRatios: ['1:1', '16:9', '9:16'],
    resolutions: ['768', '1K', '1.5K', '2K', '4K'],
    references: { min: 0, max: 10 },
    pricing: [
      { billable: 'output_image', unit: 'image', cost_usd: 0.041, variant: '768' },
      { billable: 'output_image', unit: 'image', cost_usd: 0.048, variant: '1k' },
      { billable: 'output_image', unit: 'image', cost_usd: 0.07, variant: '1.5k' },
      { billable: 'output_image', unit: 'image', cost_usd: 0.1, variant: '2k' },
      { billable: 'output_image', unit: 'image', cost_usd: 0.607, variant: '4k' },
    ],
  },
  {
    id: 'krea/k3-edit',
    name: 'Krea: K3 Edit',
    aspectRatios: ['1:1', '16:9', '9:16'],
    resolutions: ['1K', '2K'],
    references: { min: 1, max: 8 },
    seed: true,
    pricing: [
      { billable: 'output_image', unit: 'image', cost_usd: 0.03 },
      { billable: 'output_image', unit: 'image', cost_usd: 0.06, variant: '2k' },
      { billable: 'input_image', unit: 'image', cost_usd: 0.02 },
      { billable: 'input_image', unit: 'image', cost_usd: 0.07, variant: '2k' },
      {
        billable: 'output_image',
        unit: 'request',
        cost_usd: 0.02,
        variant: 'high_thinking_surcharge',
      },
    ],
  },
];

/**
 * How the fake answers one call that draws, by its number from 1: `ok` a picture as base64, `url` a picture as an address,
 * `error-body` a 200 whose body holds an error (its `code`), `hold` no answer until {@link FakeOpenRouter.release}, `drop` a destroyed
 * socket, and the HTTP failures the studio tells apart (401, 402, 403, 408, 429, 502, 503, 500).
 */
export type FakeOpenRouterBehavior =
  | { readonly kind: 'ok' | 'url' | 'hold' | 'drop' }
  | { readonly kind: 'error-body'; readonly code: number }
  | { readonly kind: 'status'; readonly status: 401 | 402 | 403 | 408 | 429 | 500 | 502 | 503 };

/** One request the fake saw: what a test asserts a client did (and never did). */
export interface FakeOpenRouterRequest extends LoggedRequest {
  /** The names of the headers whose value holds the key: the key rides in `authorization` alone. */
  readonly keyedHeaders: readonly string[];
}

/** What `startFakeOpenRouter` takes. */
export interface FakeOpenRouterOptions {
  /** The key the fake accepts (a wrong or missing one is a 401); default `openrouter-test-key`. */
  readonly key?: string;
  /** The models the list holds, read at each call; default {@link DEFAULT_FAKE_OPENROUTER_MODELS}. */
  readonly models?: () => readonly FakeOpenRouterModel[];
  /** The behaviour of each call that draws, by its number from 1; default `ok`. */
  readonly behave?: (callNumber: number) => FakeOpenRouterBehavior;
  /** Whether the list of models is answered 503 (the provider is away). */
  readonly failList?: () => boolean;
}

/** A running fake of OpenRouter's image API. */
export interface FakeOpenRouter {
  /** `http://127.0.0.1:<port>`: the API's address for the client under test. */
  readonly baseUrl: string;
  /** The key the fake accepts. */
  readonly key: string;
  /** Every request, in order (a picture's included). */
  readonly requests: FakeOpenRouterRequest[];
  /** The body of every call that draws, in order: how often the studio sent a paid call, and what. */
  readonly calls: Record<string, unknown>[];
  /** Resolves once the n-th call that draws has arrived (from 1). */
  called(n: number): Promise<void>;
  /** Lets every call held by `hold` answer. */
  release(): void;
  close(): Promise<void>;
}

const failure = (response: ServerResponse, status: number, message: string): void => {
  sendJson(response, status, { error: { code: status, message } });
};

/** The model as the list shows it: the parameter list and the modalities in the provider's shape. */
const listed = (model: FakeOpenRouterModel) => ({
  id: model.id,
  name: model.name ?? model.id,
  supported_parameters: {
    n: { type: 'range', min: 1, max: 4 },
    ...(model.aspectRatios === undefined
      ? {}
      : { aspect_ratio: { type: 'enum', values: model.aspectRatios } }),
    ...(model.resolutions === undefined
      ? {}
      : { resolution: { type: 'enum', values: model.resolutions } }),
    ...(model.references === undefined
      ? {}
      : { input_references: { type: 'range', ...model.references } }),
    ...(model.seed === true ? { seed: { type: 'boolean' } } : {}),
  },
  input_modalities: [{ type: model.input ?? 'text' }],
  output_modalities: [{ type: model.output ?? 'image' }],
  endpoints: `/api/v1/images/models/${model.id}/endpoints`,
});

/** The failure a status behaviour stands for, in the words the provider uses. */
const STATUS_WORDS: Readonly<Record<number, string>> = {
  401: 'Invalid credentials',
  402: 'Insufficient credits',
  403: 'Input was flagged by moderation',
  408: 'Request timed out',
  429: 'Rate limited',
  500: 'Internal error',
  502: 'Provider returned an invalid response',
  503: 'No provider meets the routing requirements',
};

/** Everything one fake server keeps. */
interface FakeState extends FakeBook<Record<string, unknown>, FakeOpenRouterRequest> {
  readonly options: FakeOpenRouterOptions;
  readonly key: string;
}

const modelsOf = (state: FakeState): readonly FakeOpenRouterModel[] =>
  state.options.models?.() ?? DEFAULT_FAKE_OPENROUTER_MODELS;

/** `GET /api/v1/images/models/{author}/{slug}/endpoints`: the endpoint of the model with its price entries. */
const endpoints = (state: FakeState, response: ServerResponse, id: string): void => {
  const model = modelsOf(state).find((one) => one.id === id);
  if (model === undefined) {
    failure(response, 404, 'No such model');
    return;
  }
  sendJson(response, 200, {
    data: {
      id: model.id,
      endpoints: [
        {
          provider_name: 'Fake',
          provider_slug: 'fake',
          pricing: model.pricing ?? [],
          supported_parameters: {},
        },
      ],
    },
  });
};

/** Answers a call that draws, as its number's behaviour says. */
const draw = async (
  state: FakeState,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> => {
  const turn = await awaitTurn(state, request, await readBody(request), state.options.behave);
  if (turn === undefined) {
    return;
  }
  const { number, behavior } = turn;
  if (behavior.kind === 'status') {
    failure(response, behavior.status, STATUS_WORDS[behavior.status] ?? 'failed');
    return;
  }
  if (behavior.kind === 'error-body') {
    sendJson(response, 200, {
      error: { code: behavior.code, message: STATUS_WORDS[behavior.code] ?? 'failed' },
    });
    return;
  }
  const item =
    behavior.kind === 'url'
      ? { url: `${state.base}/files/call-${String(number)}.png`, media_type: 'image/png' }
      : { b64_json: state.picture.toString('base64'), media_type: 'image/png' };
  response.setHeader('x-generation-id', `gen-${String(number)}`);
  sendJson(response, 200, { created: 1, data: [item], usage: { cost: 0 } });
};

/** The reads that carry the key: the list of models and each model's endpoints (else 404). */
const answerRead = (state: FakeState, response: ServerResponse, call: FakeCall): void => {
  const modelId = /^\/api\/v1\/images\/models\/(.+)\/endpoints$/.exec(call.url.pathname)?.[1];
  const isList = call.url.pathname === '/api/v1/images/models';
  if (call.method !== 'GET' || (!isList && modelId === undefined)) {
    failure(response, 404, 'Not found');
    return;
  }
  if (modelId !== undefined) {
    endpoints(state, response, decodeURIComponent(modelId));
    return;
  }
  if (state.options.failList?.() === true) {
    failure(response, 503, STATUS_WORDS[503] ?? 'unavailable');
    return;
  }
  sendJson(response, 200, { data: modelsOf(state).map(listed) });
};

const route = async (
  state: FakeState,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> => {
  const call = logRequest(state, request, (value) => value.includes(state.key));
  if (serveFile(state, call, response)) {
    return;
  }
  const { url, method, authorization } = call;
  if (authorization !== `Bearer ${state.key}`) {
    failure(response, 401, 'No auth credentials found');
    return;
  }
  if (method === 'POST' && url.pathname === '/api/v1/images') {
    await draw(state, request, response);
    return;
  }
  answerRead(state, response, call);
};

/**
 * A fake of OpenRouter's image API on a port of its own (never the real address): the list of image models, each model's endpoints with
 * their prices, and the call that draws, in the shapes the provider documents. It keeps a log of every request and every drawing call, so a
 * test proves a paid call was sent once and that the key rode in the `Authorization` header alone.
 */
export const startFakeOpenRouter = async (
  options: FakeOpenRouterOptions = {},
): Promise<FakeOpenRouter> => {
  const state: FakeState = {
    ...(await newFakeBook<Record<string, unknown>, FakeOpenRouterRequest>()),
    options,
    key: options.key ?? 'openrouter-test-key',
  };
  const listening = await listenFake((request, response) => route(state, request, response));
  state.base = listening.base;
  return { ...bookHandle(state, listening), key: state.key, baseUrl: state.base };
};
