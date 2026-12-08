import { afterEach, describe, expect, it } from 'vitest';

import {
  fakeStudio,
  inputsOf,
  seen,
  stopFakeStudio,
  studioRoutes,
} from '../testing/fake-studio.ts';
import { CATALOG_PAGE, CIVITAI_PAGE } from '../testing/fixtures.ts';
import { testTool } from './testing/tool-context.ts';
import { MODELS_FIELDS, runModels } from './tools/models.ts';

afterEach(stopFakeStudio);

const model = (id: string, remote?: { provider: string; type: string }) => ({
  id,
  name: id,
  engine: 'comfy',
  modes: [{ name: 't2i', label: 'Text', inputs: { refs: null, init: false, mask: false } }],
  profiles: [
    { name: 'standard', label: 'Standard', longSide: 1024, steps: 25, cfg: 1, cfgWithNegative: 1 },
  ],
  aspects: ['1:1', '4:5'],
  steps: { min: 1, max: 60 },
  cfg: { min: 1, max: 10, step: 0.5 },
  samplers: ['euler'],
  schedulers: ['simple'],
  limits: { minSide: 512, maxSide: 2048 },
  supports: { loras: true, negative: true, transparent: false },
  ...(remote && { remote }),
});

const lora = (name: string, compatibility: string) => ({
  name,
  sha256: null,
  sizeBytes: 10,
  modifiedAt: '2026-10-16T10:00:00.000Z',
  path: { win: `E:\\loras\\${name}`, wsl: `/mnt/e/loras/${name}` },
  compatibility,
  reason: compatibility === 'compatible' ? undefined : 'other base',
  triggerWords: ['fur'],
  label: name,
  triggerSource: null,
});

const studio = () =>
  fakeStudio(
    studioRoutes({
      '/rpc/models/list': () => [
        model('qwen-image-2.1'),
        model('stub', { provider: 'fal', type: 'fal' }),
      ],
      '/rpc/models/catalog': () => CATALOG_PAGE,
      '/rpc/loras/list': () => [
        lora('a.safetensors', 'compatible'),
        lora('b.safetensors', 'incompatible'),
        lora('c.safetensors', 'unknown'),
      ],
    }),
  );

describe('models', () => {
  it('lists models with samplers, schedulers and limits and without the engine', async () => {
    const { tool } = testTool(await studio());
    const outcome = await runModels({}, tool);
    const { models } = (outcome as { result: { models: Record<string, unknown>[] } }).result;
    expect(models.map((one) => one.id)).toEqual(['qwen-image-2.1', 'stub']);
    expect(models[0]).toMatchObject({
      samplers: ['euler'],
      schedulers: ['simple'],
      limits: { maxSide: 2048 },
      aspects: ['1:1', '4:5'],
    });
    expect(models[0]).not.toHaveProperty('engine');
    expect(models[1]).toMatchObject({ remote: { provider: 'fal' } }); // a model that spends money says so
    expect(models[0]).not.toHaveProperty('remote');
  });

  it('narrows to one model, and NOT_FOUND names the known ones', async () => {
    const { tool } = testTool(await studio());
    expect(await runModels({ model: 'stub' }, tool)).toMatchObject({
      result: { models: [{ id: 'stub' }] },
    });
    expect(await runModels({ model: 'nope' }, tool)).toMatchObject({
      exitCode: 1,
      error: { code: 'NOT_FOUND', message: expect.stringContaining('stub') as unknown },
    });
  });

  it('lists the LoRAs concisely, each with its verdict for the model named', async () => {
    const { tool } = testTool(await studio());
    const outcome = await runModels({ action: 'loras', model: 'stub' }, tool);
    expect(inputsOf('/rpc/loras/list')).toEqual([{ model: 'stub' }]);
    const { loras } = (outcome as { result: { loras: Record<string, unknown>[] } }).result;
    expect(loras[0]).toEqual({
      name: 'a.safetensors',
      label: 'a.safetensors',
      compatibility: 'compatible',
      triggerWords: ['fur'],
    });
    expect(loras.map((one) => one.compatibility)).toEqual([
      'compatible',
      'incompatible',
      'unknown',
    ]);
    expect(loras[0]).not.toHaveProperty('sha256');
  });

  it('returns the whole catalog, judged, when no model is named', async () => {
    const { tool } = testTool(await studio());
    const outcome = await runModels({ action: 'loras' }, tool);
    const { loras } = (outcome as { result: { loras: Record<string, unknown>[] } }).result;
    expect(loras).toHaveLength(3);
    expect(loras[1]).toMatchObject({ compatibility: 'incompatible', reason: 'other base' });
  });

  it('lists the Дифузія catalog with each model’s fit, without the picture path and the rank', async () => {
    const { tool } = testTool(await studio());
    const outcome = await runModels(
      { action: 'catalog', memory: 'all', narrow: 'flux', sort: 'new', limit: 5 },
      tool,
    );
    expect(inputsOf('/rpc/models/catalog')).toEqual([
      { sort: 'new', filters: { memory: 'all' }, installed: false, narrow: 'flux', limit: 5 },
    ]);
    const { result } = outcome as { result: { items: Record<string, unknown>[]; total: number } };
    expect(result.total).toBe(2);
    expect(result.items[0]).toMatchObject({
      id: 'z-image-turbo',
      fit: 'full',
      installed: 'complete',
    });
    expect(result.items[1]).toMatchObject({ id: 'flux1-dev', fit: 'partial', installed: 'none' });
    for (const row of result.items) {
      expect(row).not.toHaveProperty('thumb');
      expect(row).not.toHaveProperty('rank');
    }
  });

  it('lists the files being downloaded with their progress, and what ended without its file', async () => {
    const downloads = [
      {
        catalog: 'models',
        target: 'qwen-image-2.1',
        role: 'diffusion',
        name: 'qwen.safetensors',
        state: 'queued',
        received: 0,
        total: 100,
        percent: 0,
        run: { received: 0, total: 100, percent: 0 },
      },
    ];
    const leftovers = [
      {
        catalog: 'loras',
        repo: 'acme/ink',
        path: 'wash.safetensors',
        name: 'hf\\acme\\ink\\wash.safetensors',
        received: 40,
      },
    ];
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/models/downloads': () => ({ downloads }),
        '/rpc/models/endedDownloads': () => ({ failed: [], leftovers }),
      }),
    );
    const { tool } = testTool(url);

    expect(await runModels({ action: 'downloads' }, tool)).toMatchObject({
      result: { downloads, failed: [], leftovers },
    });
    expect(await runModels({ action: 'downloads', model: 'stub' }, tool)).toMatchObject({
      exitCode: 1,
      error: { code: 'INVALID_INPUT' },
    });
    expect(inputsOf('/rpc/models/downloads')).toHaveLength(1);
  });

  it('lists the Hugging Face LoRAs of a wide search without their pictures', async () => {
    const shown = {
      repo: 'a/ink',
      author: 'a',
      name: 'ink',
      likes: 1,
      downloads: 2,
      kind: 'image',
      provider: 'huggingface',
      nsfw: false,
      fileCount: 1,
      installed: false,
    };
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/loras/hubList': () => ({
          fetch: { state: 'fresh' },
          items: [{ ...shown, thumb: `/hub/images/${'a'.repeat(32)}` }],
          total: 1,
          next: null,
          hidden: 0,
        }),
      }),
    );
    const { tool } = testTool(url);

    const outcome = await runModels(
      { action: 'lora_hub', model: 'stub', search: 'ink', cursor: 50 },
      tool,
    );

    expect(outcome).toMatchObject({ result: { items: [shown], total: 1 } });
    expect(JSON.stringify(outcome)).not.toContain('/hub/images/');
    expect(inputsOf('/rpc/loras/hubList')).toEqual([
      expect.objectContaining({ model: 'stub', search: 'ink', cursor: 50 }),
    ]);
  });

  it('lists the Civitai LoRAs for a model when lora_hub names that provider', async () => {
    const url = await fakeStudio(studioRoutes({ '/rpc/loras/hubList': () => CIVITAI_PAGE }));
    const { tool } = testTool(url);

    const outcome = await runModels(
      { action: 'lora_hub', model: 'stub', provider: 'civitai' },
      tool,
    );

    expect(outcome).toMatchObject({
      result: { items: [{ repo: 'civitai/4242', provider: 'civitai' }] },
    });
    expect(inputsOf('/rpc/loras/hubList')).toEqual([
      expect.objectContaining({ model: 'stub', filters: { provider: ['civitai'] } }),
    ]);
  });

  it('lists the helper models of one kind, read-only, each with its id, state and reason', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/helpers/list': () => ({
          fetch: { state: 'fresh' },
          items: [
            {
              id: 'upscaler:4x_Former.pth',
              kind: 'upscaler',
              name: '4x Former',
              file: '4x_Former.pth',
              runner: 'upscale',
              tags: [],
              source: 'openmodeldb',
              provider: 'openmodeldb',
              state: { state: 'missing' },
              crown: false,
              advised: false,
              removable: false,
              reason: 'engine-unreadable',
            },
          ],
          total: 1,
          next: null,
          hidden: 0,
        }),
      }),
    );
    const { tool } = testTool(url);
    const outcome = await runModels(
      { action: 'helpers', kind: 'upscaler', provider: 'openmodeldb', narrow: 'form' },
      tool,
    );
    expect(inputsOf('/rpc/helpers/list')).toEqual([
      expect.objectContaining({
        filters: { kind: ['upscaler'], provider: ['openmodeldb'] },
        narrow: 'form',
      }),
    ]);
    expect(outcome).toMatchObject({
      result: {
        items: [
          {
            id: 'upscaler:4x_Former.pth',
            state: { state: 'missing' },
            reason: 'engine-unreadable',
          },
        ],
      },
    });
  });

  it('sets the family of a model file of his own with one settings.set and answers its row; a catalog model has none', async () => {
    const id = 'local-mine-0a1b2c3d';
    const { tool } = testTool(
      await fakeStudio(
        studioRoutes({
          '/rpc/settings/set': () => ({
            llm: { baseUrl: 'http://127.0.0.1:8080/v1', apiKeySet: false, temperature: 0.4 },
            network: { allowedHosts: [], lan: true, port: 9240 },
            paths: {},
            devices: { textEncoder: {} },
            models: { variants: {} },
          }),
          '/rpc/models/detail': () => ({
            id,
            label: 'mine',
            maker: 'Свій файл',
            modes: [],
            license: { name: 'невідома', commercial: 'unknown' },
            bytes: 5,
            missingBytes: 0,
            fit: 'unknown',
            installed: 'none',
            source: 'local',
            provider: 'local',
            rank: 50_000,
            gpu: null,
            ramMb: null,
            unbuilt: 'Рахую відбиток файлу',
            local: {
              file: 'mine.safetensors',
              folder: 'checkpoints',
              familyFrom: 'chosen',
              family: 'sdxl-base',
              candidates: ['sdxl-base', 'generic'],
            },
            description: 'x',
            readme: '',
            document: [],
            images: [],
            fetch: { state: 'fresh' },
            recommended: {},
            overrides: {},
            effective: {},
          }),
        }),
      ),
    );

    const done = await runModels({ action: 'family', model: id, family: 'sdxl-base' }, tool);
    const cleared = await runModels({ action: 'family', model: id, family: 'none' }, tool);

    expect(inputsOf('/rpc/settings/set')).toEqual([
      { models: { families: { [id]: 'sdxl-base' } } },
      { models: { families: { [id]: null } } },
    ]);
    expect(done).toMatchObject({
      result: { model: id, family: 'sdxl-base', row: { local: { family: 'sdxl-base' } } },
    });
    expect(cleared).toMatchObject({ result: { family: 'none' } });
    expect(
      await runModels({ action: 'family', model: 'qwen-image-2.1', family: 'generic' }, tool),
    ).toMatchObject({
      exitCode: 1,
      error: { code: 'INVALID_INPUT' },
    });
    expect(inputsOf('/rpc/settings/set')).toHaveLength(2);
  });

  it('refuses a field outside the action row, sending nothing', async () => {
    const { tool } = testTool(await studio());
    expect(Object.keys(MODELS_FIELDS)).toEqual([
      'list',
      'loras',
      'lora_recommended',
      'lora_hub',
      'catalog',
      'helpers',
      'downloads',
      'family',
    ]);
    expect(await runModels({ action: 'list', limit: 3 } as never, tool)).toMatchObject({
      exitCode: 1,
      error: { code: 'INVALID_INPUT' },
    });
    expect(await runModels({ action: 'catalog', model: 'stub' }, tool)).toMatchObject({
      exitCode: 1,
      error: { code: 'INVALID_INPUT' },
    });
    expect(seen).toHaveLength(0);
  });
});
