import { createServer } from 'node:http';

import { AppError } from '@onart/contracts';
import { afterEach, describe, expect, it } from 'vitest';

import { makeOpenAiClient } from './openai-client.ts';

import type { LlmSettings } from '@onart/core';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';

interface Seen {
  method: string;
  url: string;
  authorization: string | undefined;
  body: unknown;
}

type Handler = (request: Seen, response: ServerResponse) => void;

const servers: Server[] = [];

/** A fake OpenAI-compatible server on a free port; `handler` answers each request. */
const serve = async (handler: Handler): Promise<{ baseUrl: string; seen: Seen[] }> => {
  const seen: Seen[] = [];
  const server = createServer((request: IncomingMessage, response: ServerResponse) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      const one: Seen = {
        method: request.method ?? '',
        url: request.url ?? '',
        authorization: request.headers.authorization,
        body: text === '' ? undefined : (JSON.parse(text) as unknown),
      };
      seen.push(one);
      handler(one, response);
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;
  return { baseUrl: `http://127.0.0.1:${String(port)}/v1`, seen };
};

afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>((resolve) => {
      server.close(() => {
        resolve();
      });
    });
  }
});

const json = (response: ServerResponse, status: number, body: unknown): void => {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body));
};

const settingsFor = (baseUrl: string, extra: Partial<LlmSettings> = {}): LlmSettings => ({
  baseUrl,
  temperature: 0.4,
  timeoutMs: 5000,
  ...extra,
});

const clientFor = (baseUrl: string, extra: Partial<LlmSettings> = {}) =>
  makeOpenAiClient({ settings: () => Promise.resolve(settingsFor(baseUrl, extra)) });

const REQUEST = {
  model: 'qwen',
  messages: [{ role: 'user', content: 'hi' }],
  temperature: 0.4,
} as const;

const failure = async (work: Promise<unknown>): Promise<AppError> => {
  const error = await work.then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
  if (!(error instanceof AppError)) {
    throw new Error(`expected an AppError, got ${String(error)}`);
  }
  return error;
};

const completion = (content: string | null) => ({
  choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
});

describe('makeOpenAiClient.chat', () => {
  it('POSTs the standard chat request and returns the first choice text', async () => {
    const { baseUrl, seen } = await serve((_request, response) => {
      json(response, 200, completion('hello there'));
    });

    const text = await clientFor(baseUrl).chat(REQUEST);

    expect(text).toBe('hello there');
    expect(seen).toEqual([
      {
        method: 'POST',
        url: '/v1/chat/completions',
        authorization: undefined,
        body: { model: 'qwen', messages: REQUEST.messages, temperature: 0.4, stream: false },
      },
    ]);
  });

  it('sends top_p, top_k, min_p and presence_penalty only for the values the settings give, and ignores a request’s', async () => {
    const { baseUrl, seen } = await serve((_request, response) => {
      json(response, 200, completion('ok'));
    });
    const client = (extra: object = {}) => clientFor(baseUrl, extra);

    await client().chat(REQUEST);
    await client({
      sampling: { topP: 0.8, topK: 20, minP: 0, presencePenalty: 1.5 },
    }).chat(REQUEST);
    await client({ sampling: { topK: 40 } }).chat(REQUEST);
    // the sampling is the settings' alone: a field on the request is not sent as it stands
    await client().chat({ ...REQUEST, sampling: { topP: 0.1 } });

    const bodies = seen.map((one) => one.body);
    expect(bodies[0]).toEqual({
      model: 'qwen',
      messages: REQUEST.messages,
      temperature: 0.4,
      stream: false,
    });
    expect(bodies[1]).toMatchObject({
      temperature: 0.4,
      top_p: 0.8,
      top_k: 20,
      min_p: 0,
      presence_penalty: 1.5,
    });
    expect(bodies[2]).toMatchObject({ top_k: 40 });
    expect(bodies[2]).not.toHaveProperty('top_p');
    expect(bodies[2]).not.toHaveProperty('min_p');
    expect(bodies[3]).not.toHaveProperty('top_p');
  });

  it('asks its settings source with the sampling the request brings, and sends what the source resolved', async () => {
    const { baseUrl, seen } = await serve((_request, response) => {
      json(response, 200, completion('ok'));
    });
    const asked: unknown[] = [];
    const client = makeOpenAiClient({
      settings: (call) => {
        asked.push(call);
        return Promise.resolve(settingsFor(baseUrl, { sampling: { topP: call?.topP ?? 0.8 } }));
      },
    });

    await client.chat({ ...REQUEST, sampling: { topP: 0.3 } });
    await client.chat(REQUEST);

    expect(asked).toEqual([{ topP: 0.3 }, undefined]);
    expect(seen.map((one) => one.body)).toMatchObject([{ top_p: 0.3 }, { top_p: 0.8 }]);
  });

  it('sends the key as a bearer token and tolerates a trailing slash in the address', async () => {
    const { baseUrl, seen } = await serve((_request, response) => {
      json(response, 200, completion('ok'));
    });

    await clientFor(`${baseUrl}///`, { apiKey: 'sk-local' }).chat(REQUEST);

    expect(seen[0]?.url).toBe('/v1/chat/completions');
    expect(seen[0]?.authorization).toBe('Bearer sk-local');
  });

  it('reads the settings on every call: a new key and address apply at once', async () => {
    const first = await serve((_request, response) => {
      json(response, 200, completion('first'));
    });
    const second = await serve((_request, response) => {
      json(response, 200, completion('second'));
    });
    let settings = settingsFor(first.baseUrl);
    const client = makeOpenAiClient({ settings: () => Promise.resolve(settings) });

    expect(await client.chat(REQUEST)).toBe('first');
    settings = settingsFor(second.baseUrl, { apiKey: 'k2' });
    expect(await client.chat(REQUEST)).toBe('second');

    expect(second.seen[0]?.authorization).toBe('Bearer k2');
    expect(first.seen).toHaveLength(1);
  });

  it('is LLM_UNAVAILABLE when nothing listens', async () => {
    const { baseUrl } = await serve(() => undefined);
    for (const server of servers.splice(0)) {
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      });
    }
    const error = await failure(clientFor(baseUrl).chat(REQUEST));
    expect(error.code).toBe('LLM_UNAVAILABLE');
    expect(error.message).toContain('cannot be reached');
    // the queue's cool-down keys off it: a server that was never there loaded nothing
    expect(error.details).toMatchObject({ kind: 'unreachable' });
  });

  it('is LLM_UNAVAILABLE with the status and the server reason on a non-2xx answer, never the key', async () => {
    const { baseUrl } = await serve((_request, response) => {
      json(response, 401, { error: { message: 'Incorrect API key provided\nmore detail' } });
    });
    const error = await failure(clientFor(baseUrl, { apiKey: 'sk-secret' }).chat(REQUEST));
    expect(error.code).toBe('LLM_UNAVAILABLE');
    expect(error.message).toContain('answered 401: Incorrect API key provided');
    expect(error.message).not.toContain('more detail');
    expect(JSON.stringify(error.toPayload())).not.toContain('sk-secret');
    expect(error.details).toEqual({ baseUrl, status: 401 });
  });

  it('is LLM_NO_VISION when llama-server says it has no projector for a picture', async () => {
    const { baseUrl } = await serve((_request, response) => {
      json(response, 500, {
        error: {
          code: 500,
          message:
            'image input is not supported - hint: if this is unexpected, you may need to provide the mmproj',
        },
      });
    });
    const error = await failure(clientFor(baseUrl).chat(REQUEST));
    expect(error.code).toBe('LLM_NO_VISION');
    expect(error.details).toEqual({ baseUrl, status: 500 });
  });

  it('is LLM_UNAVAILABLE when the server does not answer within the timeout', async () => {
    const { baseUrl } = await serve(() => undefined);
    const error = await failure(clientFor(baseUrl, { timeoutMs: 60 }).chat(REQUEST));
    expect(error.code).toBe('LLM_UNAVAILABLE');
    expect(error.message).toContain('did not answer within 60 ms');
    expect(error.details).toMatchObject({ kind: 'timeout' });
  });

  it('is CANCELLED when the caller aborts', async () => {
    const { baseUrl } = await serve(() => undefined);
    const controller = new AbortController();
    const pending = failure(clientFor(baseUrl).chat(REQUEST, controller.signal));
    setTimeout(() => {
      controller.abort();
    }, 30);
    expect((await pending).code).toBe('CANCELLED');
  });

  it.each([
    [
      'a body that is not JSON',
      (response: ServerResponse) => {
        response.end('<html>oops</html>');
      },
    ],
    [
      'no choices',
      (response: ServerResponse) => {
        json(response, 200, { choices: [] });
      },
    ],
    [
      'a null content',
      (response: ServerResponse) => {
        json(response, 200, completion(null));
      },
    ],
    [
      'a blank content',
      (response: ServerResponse) => {
        json(response, 200, completion('  \n'));
      },
    ],
    [
      'an unknown shape',
      (response: ServerResponse) => {
        json(response, 200, { text: 'x' });
      },
    ],
  ])('is LLM_BAD_OUTPUT on %s', async (_name, reply) => {
    const { baseUrl } = await serve((_request, response) => {
      reply(response);
    });
    expect((await failure(clientFor(baseUrl).chat(REQUEST))).code).toBe('LLM_BAD_OUTPUT');
  });
});

describe('makeOpenAiClient.models', () => {
  it('GETs /models and returns each id once', async () => {
    const { baseUrl, seen } = await serve((_request, response) => {
      json(response, 200, {
        object: 'list',
        data: [{ id: 'qwen3.5-9b', object: 'model' }, { id: 'llama3' }, { id: 'qwen3.5-9b' }],
      });
    });

    expect(await clientFor(baseUrl, { apiKey: 'k' }).models()).toEqual(['qwen3.5-9b', 'llama3']);
    expect(seen).toEqual([
      { method: 'GET', url: '/v1/models', authorization: 'Bearer k', body: undefined },
    ]);
  });

  it('is LLM_UNAVAILABLE on a 404 and LLM_BAD_OUTPUT on a wrong shape', async () => {
    const missing = await serve((_request, response) => {
      json(response, 404, { error: { message: 'not found' } });
    });
    expect((await failure(clientFor(missing.baseUrl).models())).code).toBe('LLM_UNAVAILABLE');

    const odd = await serve((_request, response) => {
      json(response, 200, { models: ['a'] });
    });
    expect((await failure(clientFor(odd.baseUrl).models())).code).toBe('LLM_BAD_OUTPUT');
  });
});

/** An OpenRouter-style catalog: a model's `supported_parameters` and `default_parameters`, and a price on each entry. */
const catalog = {
  data: [
    {
      id: 'a/model',
      supported_parameters: ['temperature', 'top_p', 'max_tokens'],
      default_parameters: { temperature: 1, top_p: null },
      pricing: { prompt: '0.000001', completion: '0.000002' },
    },
    { id: 'b/model', supported_parameters: ['top_k'], pricing: { prompt: '0', completion: '0' } },
  ],
};

describe('the knobs a server reports', () => {
  it('reads llama.cpp’s /props at the server’s root, each knob with the value it starts with', async () => {
    const { baseUrl, seen } = await serve((request, response) => {
      if (request.url === '/props') {
        json(response, 200, {
          default_generation_settings: {
            params: { temperature: 0.8, top_k: 40, top_p: 0.95, min_p: 0.05, n_predict: -1 },
          },
        });
      } else {
        json(response, 200, { data: [{ id: 'gguf' }] });
      }
    });

    const report = await clientFor(baseUrl).inspect();

    expect(report.knobs).toEqual([
      { key: 'temperature', default: 0.8 },
      { key: 'topP', default: 0.95 },
      { key: 'topK', default: 40 },
      { key: 'minP', default: 0.05 },
    ]);
    expect(report.priced).toBe(false);
    expect(seen.map((one) => one.url)).toEqual(['/v1/models', '/props']);
  });

  it('reads an OpenRouter-style catalog for the chosen model alone, and says it is priced', async () => {
    const { baseUrl } = await serve((_request, response) => {
      json(response, 200, catalog);
    });

    const chosen = await clientFor(baseUrl, { model: 'a/model' }).inspect();
    const none = await clientFor(baseUrl).inspect();

    expect(chosen).toEqual({
      models: ['a/model', 'b/model'],
      knobs: [{ key: 'temperature', default: 1 }, { key: 'topP' }],
      priced: true,
    });
    expect(none.knobs).toEqual([]);
  });

  it('reports no knob from a server that has no /props either', async () => {
    const { baseUrl } = await serve((request, response) => {
      if (request.url === '/v1/models') {
        json(response, 200, { data: [{ id: 'x' }] });
      } else {
        json(response, 404, { error: { message: 'no' } });
      }
    });

    expect(await clientFor(baseUrl).inspect()).toEqual({ models: ['x'], knobs: [], priced: false });
  });

  it('puts only the reported knobs in the body of a call to an external server, and only those that are set', async () => {
    const answers = (url: string | undefined, response: ServerResponse): void => {
      json(response, 200, url === '/v1/models' ? catalog : completion('ok'));
    };
    const sampling = { topP: 0.5, topK: 10 };
    const reported = await serve((request, response) => {
      answers(request.url, response);
    });
    const unset = await serve((request, response) => {
      answers(request.url, response);
    });
    const bodyOf = (seen: Seen[]): unknown => seen.find((one) => one.method === 'POST')?.body;

    await clientFor(reported.baseUrl, { external: true, model: 'a/model', sampling }).chat(REQUEST);
    await clientFor(unset.baseUrl, { external: true, model: 'a/model' }).chat(REQUEST);

    // top_k is set but the server never reported it; top_p is reported and set
    expect(bodyOf(reported.seen)).toEqual({
      model: 'qwen',
      messages: REQUEST.messages,
      temperature: 0.4,
      top_p: 0.5,
      stream: false,
    });
    // top_p is reported but nobody set it
    expect(bodyOf(unset.seen)).not.toHaveProperty('top_p');
  });

  it('sends no temperature to a server that did not report one', async () => {
    const { baseUrl, seen } = await serve((request, response) => {
      json(response, 200, request.url === '/v1/models' ? catalog : completion('ok'));
    });

    await clientFor(baseUrl, { external: true, model: 'b/model' }).chat(REQUEST);

    expect(seen.find((one) => one.method === 'POST')?.body).not.toHaveProperty('temperature');
  });

  it('tells the cost the answer carries, and its id', async () => {
    const { baseUrl } = await serve((_request, response) => {
      json(response, 200, { ...completion('ok'), id: 'gen-7', usage: { cost: 0.0031 } });
    });
    const told: unknown[] = [];

    await clientFor(baseUrl).chat({
      ...REQUEST,
      onUsage: (usage) => {
        told.push(usage);
      },
    });

    expect(told).toEqual([{ cost: 0.0031, id: 'gen-7' }]);
  });
});
