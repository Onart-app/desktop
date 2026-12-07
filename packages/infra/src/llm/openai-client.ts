import { AppError, isRecord, LLM_KNOB_FIELDS, LLM_KNOB_KEYS } from '@onart/contracts';
import { z } from 'zod';

import type {
  LlmChatRequest,
  LlmClient,
  LlmInspection,
  LlmSettings,
  LlmSettingsSource,
  LlmUsage,
} from '@onart/core';
import type { LlmKnob, LlmKnobKey } from '@onart/contracts';

/** `POST /chat/completions`, the part of the answer we read: the first choice's text, the answer's id and the cost the server reports. */
const ChatAnswerSchema = z.object({
  id: z.string().optional(),
  choices: z.array(z.object({ message: z.object({ content: z.string().nullable() }) })).min(1),
  usage: z.object({ cost: z.number().nullish() }).nullish(),
});

/**
 * `GET /models`, the part of the answer we read: the ids, and what a server that has them says per model: the parameters it accepts and
 * their defaults (OpenRouter's `supported_parameters`, `default_parameters`) and its prices (`pricing`).
 */
const ModelsAnswerSchema = z.object({
  data: z.array(
    z.object({
      id: z.string().min(1),
      supported_parameters: z.array(z.string()).nullish(),
      default_parameters: z.record(z.string(), z.unknown()).nullish(),
      pricing: z.unknown().optional(),
    }),
  ),
});

/** `GET <root>/props` of llama.cpp, the part we read: the sampling its server starts every call with. */
const PropsAnswerSchema = z.object({
  default_generation_settings: z.record(z.string(), z.unknown()),
});

/** How long the look at llama.cpp's `/props` may take: a server that has none (nearly every other) must not hold the check. */
const PROPS_PROBE_MS = 5000;

/** How long a server's report of its knobs is trusted by a call that did not ask for it afresh. */
const REPORT_TTL_MS = 5 * 60_000;

/** The reports the checks read, by server and model, for the calls that follow: a call carries only the knobs its server reported. */
const reports = new Map<string, { at: number; knobs: readonly LlmKnob[] }>();

const reportKey = ({ baseUrl, model }: LlmSettings): string => `${baseUrl}\n${model ?? ''}`;

/** The sampling knobs of an OpenRouter-style model entry: the table's keys its `supported_parameters` name, with the default it names for each. */
const listedKnobs = (entry: z.infer<typeof ModelsAnswerSchema>['data'][number]): LlmKnob[] =>
  LLM_KNOB_KEYS.flatMap((key) => {
    const field = LLM_KNOB_FIELDS[key];
    if (!entry.supported_parameters?.includes(field)) {
      return [];
    }
    const fallback = entry.default_parameters?.[field];
    return [{ key, ...(typeof fallback === 'number' ? { default: fallback } : {}) }];
  });

/** The sampling knobs llama.cpp's `/props` reports, each with the value its server starts with. */
const propsKnobs = (answer: unknown): LlmKnob[] => {
  const generation = PropsAnswerSchema.safeParse(answer).data?.default_generation_settings;
  if (generation === undefined) {
    return [];
  }
  // newer builds nest the values in `params`, older ones carry them at the top
  const values = isRecord(generation.params) ? generation.params : generation;
  return LLM_KNOB_KEYS.flatMap((key) => {
    const value = values[LLM_KNOB_FIELDS[key]];
    return typeof value === 'number' ? [{ key, default: value }] : [];
  });
};

/**
 * The request body's sampling fields besides `temperature`: `top_p`, `top_k`, `min_p`,
 * `presence_penalty`, only those that are set (and, for a server of someone else's, reported), so an external server (OpenAI itself)
 * that refuses unknown fields is sent nothing it did not name. They come from the settings alone (the one place the sampling is carried).
 */
const samplingFields = (
  { sampling }: LlmSettings,
  reported: ReadonlySet<LlmKnobKey> | undefined,
): Record<string, number> => {
  const fields: [LlmKnobKey, number | undefined][] = [
    ['topP', sampling?.topP],
    ['topK', sampling?.topK],
    ['minP', sampling?.minP],
    ['presencePenalty', sampling?.presencePenalty],
  ];
  return Object.fromEntries(
    fields.flatMap(([key, value]) =>
      value !== undefined && (reported === undefined || reported.has(key))
        ? [[LLM_KNOB_FIELDS[key], value]]
        : [],
    ),
  );
};

/** The longest piece of a server's own error message that goes into ours. */
const MAX_REASON = 200;

/** The server's `{ error: { message } }` (OpenAI's shape) as one trimmed line, or undefined. */
const reasonOf = (body: unknown): string | undefined => {
  const parsed = z.object({ error: z.object({ message: z.string() }) }).safeParse(body);
  const line = parsed.data?.error.message.trim().split(/\r?\n/)[0] ?? '';
  if (line === '') {
    return undefined;
  }
  return line.length > MAX_REASON ? `${line.slice(0, MAX_REASON - 1)}…` : line;
};

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
};

/** What went wrong on the wire as an `AppError`: a caller's abort, a timeout or no connection. */
const wireFailure = (
  error: unknown,
  { baseUrl, timeoutMs }: { baseUrl: string; timeoutMs: number },
  limits: { caller: AbortSignal | undefined; timeout: AbortSignal },
): AppError => {
  if (limits.caller?.aborted) {
    return new AppError('CANCELLED', 'The LLM call was cancelled', { cause: error });
  }
  const waited =
    timeoutMs >= 1000 ? `${String(Math.round(timeoutMs / 1000))} s` : `${String(timeoutMs)} ms`;
  const why = limits.timeout.aborted ? `did not answer within ${waited}` : 'cannot be reached';
  return new AppError('LLM_UNAVAILABLE', `The LLM server at ${baseUrl} ${why}`, {
    details: { baseUrl, kind: limits.timeout.aborted ? 'timeout' : 'unreachable' },
    cause: error,
  });
};

/** The words llama-server uses when a chat carries a picture it has no projector for ("image input is not supported - hint: … mmproj"). */
const NO_VISION = /image input is not supported|mmproj/i;

/**
 * The answer's JSON, or the `AppError` for a non-2xx status (`LLM_UNAVAILABLE`, or `LLM_NO_VISION` when the
 * server's reason says it cannot read images) or a non-JSON body.
 */
const readAnswer = (baseUrl: string, status: number, text: string): unknown => {
  const json = parseJson(text);
  if (status < 200 || status > 299) {
    const reason = reasonOf(json);
    throw new AppError(
      reason !== undefined && NO_VISION.test(reason) ? 'LLM_NO_VISION' : 'LLM_UNAVAILABLE',
      `The LLM server at ${baseUrl} answered ${String(status)}${reason === undefined ? '' : `: ${reason}`}`,
      { details: { baseUrl, status } },
    );
  }
  if (json === undefined) {
    throw new AppError('LLM_BAD_OUTPUT', `The LLM server at ${baseUrl} did not answer with JSON`, {
      details: { baseUrl },
    });
  }
  return json;
};

/**
 * One call to the server: bearer key when set, the caller's `signal` plus the configured
 * timeout. A refused connection, a timeout or a non-2xx status is `LLM_UNAVAILABLE`; an abort
 * by the caller is `CANCELLED`; a body that is not JSON is `LLM_BAD_OUTPUT`.
 */
const call = async (
  settings: LlmSettings,
  path: string,
  body: unknown,
  signal: AbortSignal | undefined,
): Promise<unknown> => {
  const baseUrl = settings.baseUrl.replace(/\/+$/, '');
  const timeout = AbortSignal.timeout(settings.timeoutMs);
  const limit = signal === undefined ? timeout : AbortSignal.any([signal, timeout]);
  let status: number;
  let text: string;
  try {
    const response = await fetch(`${baseUrl}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(settings.apiKey ? { authorization: `Bearer ${settings.apiKey}` } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: limit,
    });
    status = response.status;
    text = await response.text();
  } catch (error) {
    throw wireFailure(
      error,
      { baseUrl, timeoutMs: settings.timeoutMs },
      { caller: signal, timeout },
    );
  }
  return readAnswer(baseUrl, status, text);
};

/** The most servers' reports kept: a studio talks to one or two, so the cap only ends a pile. */
const MAX_REPORTS = 16;

/**
 * llama.cpp's own report of its sampling, read from `<root>/props` (the base without its last `/v1`); a server without one
 * (nearly every other) answers an error, which reads as no knobs. Only a caller's abort ends the check.
 */
const probeProps = async (
  settings: LlmSettings,
  signal: AbortSignal | undefined,
): Promise<LlmKnob[]> => {
  const root = settings.baseUrl.replace(/\/+$/, '').replace(/\/v1$/, '');
  try {
    return propsKnobs(
      await call(
        { ...settings, baseUrl: root, timeoutMs: Math.min(settings.timeoutMs, PROPS_PROBE_MS) },
        '/props',
        undefined,
        signal,
      ),
    );
  } catch (error) {
    if (signal?.aborted === true) {
      throw error;
    }
    // no `/props` (or no answer to it) only means this server reports no knobs
    return [];
  }
};

/** `GET /models`: the entries the server lists. @throws {AppError} `LLM_UNAVAILABLE`, or `LLM_BAD_OUTPUT` for a list of another shape. */
const readCatalog = async (
  settings: LlmSettings,
  signal: AbortSignal | undefined,
): Promise<z.infer<typeof ModelsAnswerSchema>['data']> => {
  const parsed = ModelsAnswerSchema.safeParse(await call(settings, '/models', undefined, signal));
  if (!parsed.success) {
    throw new AppError('LLM_BAD_OUTPUT', 'The LLM server did not list its models as expected', {
      details: { baseUrl: settings.baseUrl },
    });
  }
  return parsed.data.data;
};

/** What the server at `settings` says of itself, read afresh, and kept for the calls that follow. */
const inspectServer = async (
  settings: LlmSettings,
  signal: AbortSignal | undefined,
): Promise<LlmInspection> => {
  const entries = await readCatalog(settings, signal);
  const chosen = entries.find((entry) => entry.id === settings.model);
  // a server that reports its parameters per model (OpenRouter) does so for the chosen model only; any other is asked for llama.cpp's props
  const reportsPerModel = entries.some((entry) => entry.supported_parameters != null);
  const knobs = reportsPerModel
    ? chosen === undefined
      ? []
      : listedKnobs(chosen)
    : await probeProps(settings, signal);
  if (reports.size >= MAX_REPORTS) {
    reports.clear();
  }
  reports.set(reportKey(settings), { at: Date.now(), knobs });
  return {
    models: [...new Set(entries.map((entry) => entry.id))],
    knobs,
    priced: entries.some((entry) => entry.pricing != null),
  };
};

/** The knobs a call to an external server may carry: the server's report, read once and kept; undefined for the studio's own server, which takes every value set. */
const reportedFor = async (
  settings: LlmSettings,
  signal: AbortSignal | undefined,
): Promise<ReadonlySet<LlmKnobKey> | undefined> => {
  if (settings.external !== true) {
    return undefined;
  }
  const kept = reports.get(reportKey(settings));
  if (kept !== undefined && Date.now() - kept.at < REPORT_TTL_MS) {
    return new Set(kept.knobs.map((knob) => knob.key));
  }
  try {
    return new Set((await inspectServer(settings, signal)).knobs.map((knob) => knob.key));
  } catch (error) {
    if (signal?.aborted === true) {
      throw error;
    }
    // a server that does not list its models carries no report: the call goes on with no knob, and its own failure, if any, is the call's to say
    return new Set();
  }
};

/** The body of one chat request: the knobs it may carry (`reported`, none given: every value set) and the answer's schema. */
const chatBody = (
  request: LlmChatRequest,
  settings: LlmSettings,
  reported: ReadonlySet<LlmKnobKey> | undefined,
): Record<string, unknown> => ({
  model: request.model,
  messages: request.messages,
  ...(reported === undefined || reported.has('temperature')
    ? { temperature: request.temperature }
    : {}),
  ...samplingFields(settings, reported),
  stream: false,
  // the standard structured-output field; llama-server turns it into a grammar
  ...(request.schema === undefined
    ? {}
    : {
        response_format: {
          type: 'json_schema',
          json_schema: { name: 'answer', strict: true, schema: request.schema },
        },
      }),
});

/** What an answer reports of its own call: the cost, and its id, each only when the server gave one. */
const usageOf = (answer: z.infer<typeof ChatAnswerSchema> | undefined): LlmUsage => {
  const cost = answer?.usage?.cost;
  return {
    ...(cost === null || cost === undefined ? {} : { cost }),
    ...(answer?.id === undefined ? {} : { id: answer.id }),
  };
};

/**
 * The standard OpenAI API as core's `LlmClient`, over Node's `fetch`: `chat` is
 * `POST {baseUrl}/chat/completions` (non-streaming; the first choice's text), `models` is
 * `GET {baseUrl}/models` (the ids). It works against llama-server, Ollama, LM Studio and
 * OpenAI itself: the request carries only standard fields (`response_format` when the request has a
 * `schema`; `top_p`, `top_k`, `min_p` and `presence_penalty` only when the settings give them (the request carries no sampling), as
 * llama-server's own sampling fields, which a studio-run model gets with every call). To a server of someone else's (`settings.external`)
 * a request carries a knob, the temperature included, only when that server reported it (`inspect`: OpenRouter's `supported_parameters` for
 * the chosen model, else llama.cpp's `/props`), and an answer's `usage.cost` goes to the request's `onUsage`. `settings` is asked on every call,
 * so the address, key and timeout follow the settings without a restart.
 */
export const makeOpenAiClient = (deps: { settings: LlmSettingsSource }): LlmClient => ({
  chat: async (request, signal) => {
    const settings = await deps.settings(request.sampling);
    const reported = await reportedFor(settings, signal);
    const answer = await call(
      settings,
      '/chat/completions',
      chatBody(request, settings, reported),
      signal,
    );
    const parsed = ChatAnswerSchema.safeParse(answer);
    const content = parsed.data?.choices[0]?.message.content;
    if (content === undefined || content === null || content.trim() === '') {
      throw new AppError('LLM_BAD_OUTPUT', 'The LLM server answered without any text', {
        details: { baseUrl: settings.baseUrl },
      });
    }
    request.onUsage?.(usageOf(parsed.data));
    return content;
  },
  models: async (signal) => [
    ...new Set((await readCatalog(await deps.settings(), signal)).map((entry) => entry.id)),
  ],
  inspect: async (signal) => inspectServer(await deps.settings(), signal),
});
