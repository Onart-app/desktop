import { afterEach, describe, expect, it } from 'vitest';

import {
  appError,
  fakeStudio,
  gen,
  inputsOf,
  stopFakeStudio,
  studioRoutes,
} from './testing/fake-studio.ts';
import { CATALOG_PAGE, CIVITAI_PAGE, PROFILE_MODEL } from './testing/fixtures.ts';

afterEach(stopFakeStudio);

describe('onart loras hub', () => {
  const PAGE = { fetch: { state: 'fresh' }, items: [], total: 0, next: null, hidden: 0 };

  it('asks for one page for the named model, whichever side of `hub` takes --model', async () => {
    const url = await fakeStudio(studioRoutes({ '/rpc/loras/hubList': () => PAGE }));

    const { exitCode, json } = await gen(
      ['loras', 'hub', '--model', 'stub', '--search', 'ink', '--limit', '5', '--cursor', '50'],
      { ONART_URL: url },
    );

    expect(exitCode).toBe(0);
    expect(json).toEqual(PAGE);
    expect(inputsOf('/rpc/loras/hubList')).toEqual([
      expect.objectContaining({ model: 'stub', search: 'ink', limit: 5, cursor: 50 }),
    ]);
  });

  it('lists the Civitai rows with --provider civitai, each a civitai/<id> repo, and refuses a name that is no provider', async () => {
    const url = await fakeStudio(studioRoutes({ '/rpc/loras/hubList': () => CIVITAI_PAGE }));

    const { exitCode, json } = await gen(
      ['loras', 'hub', '--model', 'stub', '--provider', 'civitai'],
      { ONART_URL: url },
    );
    const bad = await gen(['loras', 'hub', '--model', 'stub', '--provider', 'nowhere'], {
      ONART_URL: url,
    });

    expect(exitCode).toBe(0);
    expect(json).toMatchObject({
      items: [{ repo: 'civitai/4242', provider: 'civitai' }],
    });
    expect(bad.exitCode).toBe(1);
    expect(inputsOf('/rpc/loras/hubList')).toEqual([
      expect.objectContaining({ model: 'stub', filters: { provider: ['civitai'] } }),
    ]);
  });

  it('falls to the studio’s default model, and refuses a short search before any call', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/models/list': () => [PROFILE_MODEL],
        '/rpc/loras/hubList': () => PAGE,
      }),
    );

    const bad = await gen(['loras', 'hub', '--search', 'in'], { ONART_URL: url });
    expect(bad.exitCode).toBe(1);
    expect(inputsOf('/rpc/loras/hubList')).toEqual([]);

    await gen(['loras', 'hub'], { ONART_URL: url });
    expect(inputsOf('/rpc/loras/hubList')).toEqual([
      expect.objectContaining({ model: PROFILE_MODEL.id }),
    ]);
  });
});

const MODEL = {
  id: 'qwen-image-2.1',
  name: 'Qwen-Image 2.1',
  engine: 'comfy',
  modes: [{ name: 't2i', label: 'Text', inputs: { refs: null, init: false, mask: false } }],
  profiles: [
    { name: 'standard', label: 'Standard', longSide: 1024, steps: 25, cfg: 1, cfgWithNegative: 1 },
  ],
  aspects: ['1:1'],
  steps: { min: 1, max: 60 },
  cfg: { min: 1, max: 10, step: 0.5 },
  samplers: ['euler'],
  schedulers: ['simple'],
  supports: { loras: true, negative: true, transparent: false },
};

describe('onart models', () => {
  it('lists the models a request can name, as an object, and narrows to one', async () => {
    const url = await fakeStudio(
      studioRoutes({ '/rpc/models/list': () => [MODEL, { ...MODEL, id: 'stub' }] }),
    );

    const all = await gen(['models'], { ONART_URL: url });
    expect(all.exitCode).toBe(0);
    expect(all.json).toMatchObject({ models: [{ id: 'qwen-image-2.1' }, { id: 'stub' }] });
    expect(all.stderr).toMatch(/2 model\(s\).*--catalog/);

    const one = await gen(['models', '--model', 'stub'], { ONART_URL: url });
    expect(one.json).toMatchObject({ models: [{ id: 'stub' }] });
    const missing = await gen(['models', '--model', 'nope'], { ONART_URL: url });
    expect(missing.exitCode).toBe(1);
    expect(missing.json).toMatchObject({ error: { code: 'NOT_FOUND' } });
    const bad = await gen(['models', '--model', 'Not A Model'], { ONART_URL: url });
    expect(bad.json).toMatchObject({ error: { code: 'INVALID_INPUT' } });
  });

  it('asks for the catalog models whose files are not all here with --missing, and only for the plain list', async () => {
    const files = { installed: 'partial', bytes: 100, missingBytes: 40 };
    const url = await fakeStudio(studioRoutes({ '/rpc/models/list': () => [{ ...MODEL, files }] }));

    const plain = await gen(['models'], { ONART_URL: url });
    const wide = await gen(['models', '--missing'], { ONART_URL: url });

    expect(wide.json).toMatchObject({ models: [{ files }] });
    expect([plain.exitCode, wide.exitCode]).toEqual([0, 0]);
    expect(inputsOf('/rpc/models/list').map((input) => input ?? null)).toEqual([
      null,
      { missing: true },
    ]);
    const stray = await gen(['models', '--catalog', '--missing'], { ONART_URL: url });
    expect(stray.json).toMatchObject({ error: { code: 'INVALID_INPUT' } });
  });

  it('lists the catalog with the fit of each model, sending the flags as the input', async () => {
    const url = await fakeStudio(studioRoutes({ '/rpc/models/catalog': () => CATALOG_PAGE }));

    const bare = await gen(['models', '--catalog'], { ONART_URL: url });
    expect(bare.exitCode).toBe(0);
    expect(bare.json).toMatchObject({
      gpu: { totalMb: 12_288 },
      total: 2,
      items: [
        { id: 'z-image-turbo', fit: 'full', installed: 'complete' },
        { id: 'flux1-dev', fit: 'partial', installed: 'none' },
      ],
    });
    expect(bare.stderr).toMatch(/2 of 2 model\(s\), GPU 12288 MiB/);
    expect(inputsOf('/rpc/models/catalog')[0]).toMatchObject({ sort: 'popular', filters: {} });

    await gen(
      [
        'models',
        '--catalog',
        '--sort',
        'new',
        '--memory',
        'all',
        '--narrow',
        'flux',
        '--limit',
        '5',
      ],
      { ONART_URL: url },
    );
    expect(inputsOf('/rpc/models/catalog')[1]).toMatchObject({
      sort: 'new',
      filters: { memory: 'all' },
      narrow: 'flux',
      limit: 5,
    });
  });

  it("lists the files being downloaded and what ended without its file, and takes no other view's flag", async () => {
    const downloads = [
      {
        catalog: 'loras',
        repo: 'acme/ink',
        path: 'ink.safetensors',
        name: 'hf\\acme\\ink\\ink.safetensors',
        state: 'downloading',
        received: 40,
        total: 100,
        percent: 40,
        run: { received: 40, total: 100, percent: 40 },
      },
    ];
    const failed = [
      {
        catalog: 'llm',
        repo: 'acme/chat',
        path: 'chat-Q4.gguf',
        name: 'hf/acme/chat/chat-Q4.gguf',
        received: 5,
        total: 50,
        error: { reason: 'network', message: 'cut' },
      },
    ];
    const leftovers = [
      {
        catalog: 'models',
        target: 'qwen-image-2.1',
        role: 'diffusion',
        variant: 'int8',
        modelName: 'Qwen-Image 2.1',
        name: 'qwen.safetensors',
        received: 400,
        total: 1000,
      },
    ];
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/models/downloads': () => ({ downloads }),
        '/rpc/models/endedDownloads': () => ({ failed, leftovers }),
      }),
    );

    const listed = await gen(['models', '--downloads'], { ONART_URL: url });
    expect(listed.exitCode).toBe(0);
    expect(listed.json).toEqual({ downloads, failed, leftovers });
    expect(listed.stderr).toMatch(/1 file\(s\).*1 downloading; 1 failed; 1 leftover/);

    const mixed = await gen(['models', '--downloads', '--catalog'], { ONART_URL: url });
    expect(mixed.exitCode).toBe(1);
    expect(mixed.json).toMatchObject({ error: { code: 'INVALID_INPUT' } });
    expect(inputsOf('/rpc/models/downloads')).toHaveLength(1);
  });

  it('refuses a flag the studio would not take, or one that belongs to the other view, before calling', async () => {
    const url = await fakeStudio(studioRoutes({ '/rpc/models/catalog': () => CATALOG_PAGE }));

    for (const argv of [
      ['models', '--catalog', '--sort', 'cheapest'],
      ['models', '--catalog', '--memory', 'some'],
      ['models', '--sort', 'new'],
      ['models', '--catalog', '--model', 'stub'],
    ]) {
      const { exitCode, json } = await gen(argv, { ONART_URL: url });
      expect(exitCode, argv.join(' ')).toBe(1);
      expect(json).toMatchObject({ error: { code: 'INVALID_INPUT' } });
    }
    expect(inputsOf('/rpc/models/catalog')).toEqual([]);
  });

  it('passes a refusal of the studio on', async () => {
    const url = await fakeStudio(
      studioRoutes({ '/rpc/models/catalog': () => appError('INVALID_INPUT', 400, 'bad cursor') }),
    );
    const { exitCode, json } = await gen(['models', '--catalog', '--cursor', 'zz'], {
      ONART_URL: url,
    });
    expect(exitCode).toBe(1);
    expect(json).toMatchObject({ error: { code: 'INVALID_INPUT' } });
  });
});
