import { describe, expect, it } from 'vitest';

import { makeCivitaiClient } from './civitai-client.ts';
import { failureOf, json, serve } from './fake-hf.ts';
import { sourceAuthorization } from './hf-auth.ts';
import { makeHfClient } from './hf-client.ts';

import type { IncomingMessage } from 'node:http';

const KEY = 'civ_secret_key_0123456789';
const SHA = 'AB'.repeat(32);

/** A model as Civitai's list answers it (sparse: no `trainedWords` when empty, no `meta` on a picture without a prompt). */
const item = (id: number, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  id,
  name: `Model ${String(id)}`,
  type: 'LORA',
  nsfw: false,
  allowCommercialUse: ['Image', 'Rent'],
  stats: { downloadCount: 500, thumbsUpCount: 20 },
  creator: { username: 'maker', image: null },
  modelVersions: [
    {
      id: id * 10,
      baseModel: 'SDXL 1.0',
      trainedWords: ['inkwash'],
      availability: 'Public',
      publishedAt: '2026-03-01T00:00:00.000Z',
      files: [
        {
          name: 'ink.safetensors',
          sizeKB: 2048.5,
          type: 'Model',
          primary: true,
          metadata: { format: 'SafeTensor' },
          hashes: { SHA256: SHA },
        },
        { name: 'ink.json', sizeKB: 1, type: 'Config', hashes: {} },
      ],
      images: [
        { url: 'https://image.civitai.com/x/1.jpeg', type: 'image', nsfwLevel: 1 },
        { url: 'https://image.civitai.com/x/2.mp4', type: 'video', nsfwLevel: 1 },
      ],
    },
  ],
  ...extra,
});

/** A fake clock: `wait` records each sleep and moves the time on by it. */
const clock = () => {
  const state = { time: 1_000_000, waited: [] as number[] };
  return {
    state,
    now: () => state.time,
    sleep: (ms: number): Promise<void> => {
      state.waited.push(ms);
      state.time += ms;
      return Promise.resolve();
    },
  };
};

const bearerOf = (request: IncomingMessage): string | undefined => request.headers.authorization;

describe('list', () => {
  it('asks for the LoRAs of the bases by cursor with the key as a bearer and never in the address, and shapes the answer', async () => {
    const { baseUrl, seen } = await serve((request, response) => {
      const cursor = new URL(request.url ?? '', 'http://x').searchParams.get('cursor');
      json(
        response,
        200,
        cursor === null
          ? { items: [item(1), { nonsense: true }, item(2)], metadata: { nextCursor: '5|6' } }
          : { items: [item(2), item(3)], metadata: {} },
      );
    });
    const client = makeCivitaiClient({ baseUrl, key: () => KEY });

    const { models } = await client.list({ bases: ['SDXL 1.0', 'Pony'], query: 'ink' });

    expect(models.map((model) => model.id)).toEqual([1, 2, 3]);
    expect(models[0]).toMatchObject({
      name: 'Model 1',
      creator: 'maker',
      downloads: 500,
      likes: 20,
      commercial: ['Image', 'Rent'],
      createdAt: '2026-03-01T00:00:00.000Z',
    });
    // the config file and the video are no weights and no picture
    expect(models[0]?.versions[0]).toMatchObject({
      id: 10,
      baseModel: 'SDXL 1.0',
      trainedWords: ['inkwash'],
      earlyAccess: false,
      files: [{ name: 'ink.safetensors', sizeKB: 2048.5, primary: true, sha256: SHA }],
      images: [{ url: 'https://image.civitai.com/x/1.jpeg', nsfwLevel: 1 }],
    });
    const first = new URL(seen[0]?.url ?? '', 'http://x');
    expect(first.pathname).toBe('/api/v1/models');
    expect(first.searchParams.getAll('baseModels')).toEqual(['SDXL 1.0', 'Pony']);
    expect(Object.fromEntries(first.searchParams)).toMatchObject({
      types: 'LORA',
      sort: 'Most Downloaded',
      nsfw: 'false',
      query: 'ink',
    });
    expect(new URL(seen[1]?.url ?? '', 'http://x').searchParams.get('cursor')).toBe('5|6');
    expect(seen.map((one) => one.headers.authorization)).toEqual([
      `Bearer ${KEY}`,
      `Bearer ${KEY}`,
    ]);
    expect(seen.some((one) => one.url.includes(KEY))).toBe(false);
  });

  it('reads the key at each call: one stored later is sent, one removed is not', async () => {
    let stored: string | undefined;
    const { baseUrl, seen } = await serve((_request, response) => {
      json(response, 200, { items: [], metadata: {} });
    });
    const client = makeCivitaiClient({ baseUrl, key: () => stored });

    await client.list({ bases: ['Qwen'] });
    stored = KEY;
    await client.list({ bases: ['Qwen'] });
    stored = undefined;
    await client.list({ bases: ['Qwen'] });

    expect(seen.map((one) => one.headers.authorization)).toEqual([
      undefined,
      `Bearer ${KEY}`,
      undefined,
    ]);
  });
});

describe('model', () => {
  it('reads one model and answers a gone or archived one as a 404', async () => {
    const { baseUrl, seen } = await serve((request, response) => {
      if (request.url === '/api/v1/models/7') {
        json(response, 200, item(7));
      } else {
        json(response, 404, { error: 'No model with id 8' });
      }
    });
    const client = makeCivitaiClient({ baseUrl });

    expect((await client.model(7)).id).toBe(7);
    const gone = await failureOf(client.model(8));

    expect(gone.details).toMatchObject({ reason: 'http', status: 404 });
    expect(seen[0]?.headers.authorization).toBeUndefined();
  });

  it('refuses a model that is no LoRA and an id that is no id', async () => {
    const { baseUrl, seen } = await serve((_request, response) => {
      json(response, 200, item(9, { type: 'Checkpoint' }));
    });
    const client = makeCivitaiClient({ baseUrl });

    expect((await failureOf(client.model(9))).details?.reason).toBe('format');
    expect((await failureOf(client.model(-1))).code).toBe('INVALID_INPUT');
    expect(seen).toHaveLength(1);
  });
});

describe('429', () => {
  it('waits for the Retry-After of the answer and asks again', async () => {
    let calls = 0;
    const { baseUrl } = await serve((_request, response) => {
      calls += 1;
      if (calls === 1) {
        json(response, 429, { error: 'slow down' }, { 'retry-after': '7' });
      } else {
        json(response, 200, { items: [item(1)], metadata: {} });
      }
    });
    const time = clock();

    const { models } = await makeCivitaiClient({ baseUrl, now: time.now, sleep: time.sleep }).list({
      bases: ['SDXL 1.0'],
    });

    expect(models).toHaveLength(1);
    expect(time.state.waited).toEqual([7000]);
  });

  it('backs off 1 s, then 2 s, when the answer names no time, and reports it after three waits', async () => {
    const { baseUrl, seen } = await serve((_request, response) => {
      json(response, 429, {});
    });
    const time = clock();

    const error = await failureOf(
      makeCivitaiClient({ baseUrl, now: time.now, sleep: time.sleep }).model(1),
    );

    expect(time.state.waited).toEqual([1000, 2000, 4000]);
    expect(seen).toHaveLength(4);
    expect(error.details).toMatchObject({ reason: 'rate-limited' });
    expect(error.details?.retryAt).toBeGreaterThan(time.state.time);
  });

  it('does not sit through a long Retry-After: it reports the time to come back', async () => {
    const { baseUrl, seen } = await serve((_request, response) => {
      json(response, 429, {}, { 'retry-after': '600' });
    });
    const time = clock();

    const error = await failureOf(
      makeCivitaiClient({ baseUrl, now: time.now, sleep: time.sleep }).model(1),
    );

    expect(time.state.waited).toEqual([]);
    expect(seen).toHaveLength(1);
    expect(error.details).toMatchObject({ reason: 'rate-limited', retryAt: 1_000_000 + 600_000 });
  });
});

describe('a refused key', () => {
  it('asks again without a key a 401 that carried one, so a public list goes on', async () => {
    const { baseUrl, seen } = await serve((request, response) => {
      if (bearerOf(request) === undefined) {
        json(response, 200, { items: [item(1)], metadata: {} });
      } else {
        json(response, 401, { error: 'bad key' });
      }
    });

    const { models } = await makeCivitaiClient({ baseUrl, key: () => KEY }).list({ bases: ['A'] });

    expect(models).toHaveLength(1);
    expect(seen.map((one) => one.headers.authorization)).toEqual([`Bearer ${KEY}`, undefined]);
  });

  it('says gated, with whether the key was sent, and never writes the key in the error', async () => {
    const { baseUrl } = await serve((_request, response) => {
      json(response, 403, { error: 'no' });
    });

    const withKey = await failureOf(makeCivitaiClient({ baseUrl, key: () => KEY }).model(1));
    const without = await failureOf(makeCivitaiClient({ baseUrl }).model(1));

    expect(withKey.details).toMatchObject({ reason: 'gated', status: 403, keySent: true });
    expect(without.details).toMatchObject({ reason: 'gated', status: 403, keySent: false });
    expect(JSON.stringify([withKey.message, withKey.details])).not.toContain(KEY);
  });
});

describe('redirects', () => {
  it('never follows one, so the key goes nowhere but the API', async () => {
    const { baseUrl, seen } = await serve((_request, response) => {
      response.writeHead(302, { location: 'http://evil.invalid/x' }).end();
    });

    const error = await failureOf(makeCivitaiClient({ baseUrl, key: () => KEY }).model(1));

    expect(error.details).toMatchObject({ reason: 'http', status: 302 });
    expect(seen).toHaveLength(1);
  });
});

describe('the picture host', () => {
  const PNG = Buffer.from('89504e470d0a1a0a', 'hex');

  it("serves Civitai's image host through the Hugging Face client's picture call without the token, and refuses any other host", async () => {
    const { baseUrl, seen } = await serve((_request, response) => {
      response.writeHead(200, { 'content-type': 'image/png' }).end(PNG);
    });
    const toFake: typeof fetch = (input, init) =>
      fetch((input as URL).href.replace('https://image.civitai.com', baseUrl), init);
    const client = makeHfClient({ fetch: toFake, token: () => 'hf_token' });

    const bytes = await client.image('https://image.civitai.com/x/original=true/1.jpeg');
    const other = await failureOf(client.image('https://cdn.example.com/x.jpeg'));
    const lookalike = await failureOf(client.image('https://image.civitai.com.evil.test/x.jpeg'));

    expect(Buffer.from(bytes)).toEqual(PNG);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.headers.authorization).toBeUndefined();
    expect(other.details?.reason).toBe('format');
    expect(lookalike.details?.reason).toBe('format');
  });
});

describe('sourceAuthorization', () => {
  const authorize = sourceAuthorization({ huggingface: () => 'hf_t', civitai: () => KEY });

  it("gives each source's key to its own host's pinned URL only", () => {
    expect(authorize('https://civitai.com/api/download/models/12')).toBe(`Bearer ${KEY}`);
    expect(authorize('https://huggingface.co/a/b/resolve/main/x.safetensors')).toBe('Bearer hf_t');
    expect(authorize('https://image.civitai.com/x.jpeg')).toBeUndefined();
    expect(authorize('https://civitai.com.evil.test/x')).toBeUndefined();
    expect(authorize('http://civitai.com/api/download/models/12')).toBeUndefined();
    expect(authorize('https://r2.cloudflarestorage.com/x')).toBeUndefined();
    expect(authorize('not a url')).toBeUndefined();
  });

  it('sends nothing for a source with no key stored', () => {
    const none = sourceAuthorization({ huggingface: () => undefined, civitai: () => '' });

    expect(none('https://civitai.com/api/download/models/12')).toBeUndefined();
    expect(none('https://huggingface.co/a/b/resolve/main/x')).toBeUndefined();
  });
});
