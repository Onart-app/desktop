import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  ASPECT_PRESETS,
  CLIENT_HEADER,
  GenerationRequestSchema,
  ModelInfoSchema,
  validateRequest,
} from '@onart/contracts';
import { makeEngineRegistry } from '@onart/core';
import { makeStubEngine } from '@onart/infra';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { buildAdapterRegistry } from './adapters.ts';
import { loadConfig } from './config.ts';
import { createApp } from './create-app.ts';
import { makeFakeComfyEngine } from './testing/fake-comfy-engine.ts';
import { noGpu } from './testing/no-gpu.ts';
import { clientFor as studioClientFor } from './testing/studio-world.ts';

import type { StudioApp } from './create-app.ts';
import type { EngineSetupFactory } from './engines.ts';
import type { ApiContract, GenerationRequest, ModelInfo, ModelListInput } from '@onart/contracts';
import type { ContractRouterClient } from '@orpc/contract';

type Client = ContractRouterClient<ApiContract>;

const clientFor = (url: string): Client => studioClientFor(url, { [CLIENT_HEADER]: 'test' });

let dataDir: string;
const apps: StudioApp[] = [];

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'server-models-'));
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.stop()));
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

const engines: EngineSetupFactory = (context) => {
  const engineDir = join(context.dataDir, 'engine');
  return Promise.resolve({
    registry: makeEngineRegistry([
      {
        engine: makeFakeComfyEngine(engineDir),
        version: 'fake comfy',
        lock: 'lock.test',
        usesGpu: false,
      },
      { engine: makeStubEngine({ engineDir }), version: 'stub 1', lock: 'stub.1', usesGpu: false },
    ]),
    status: () => ({ kind: 'comfy', state: 'stopped', model: null }),
  });
};

const listModels = async (input?: ModelListInput): Promise<ModelInfo[]> => {
  const app = createApp(await loadConfig({ dataDir, port: 0 }), { engines, gpu: noGpu });
  apps.push(app);
  const studio = await app.start();
  return clientFor(studio.url).models.list(input);
};

/** The models written by hand, listed with the files they lack: this disk holds none of Qwen's. */
const handModels = async (): Promise<ModelInfo[]> =>
  (await listModels({ missing: true })).filter((model) => HAND.includes(model.id));

const FRAME = 'frm_0000000001';
const HAND = ['qwen-image-2.1', 'stub'];

/** One request per mode and profile of a model, built only from its `ModelInfo`. */
const requestsFor = (model: ModelInfo): GenerationRequest[] =>
  model.modes.flatMap((mode) =>
    model.profiles.map((profile) =>
      GenerationRequestSchema.parse({
        projectId: 'prj_0000000001',
        threadId: 'thr_0000000001',
        model: model.id,
        mode: mode.name,
        prompt: 'x',
        profile: profile.name,
        aspect: model.aspects[0],
        refs: mode.inputs.refs === null ? undefined : Array(mode.inputs.refs.min).fill(FRAME),
        init: mode.inputs.init ? FRAME : undefined,
        mask: mode.inputs.mask ? FRAME : undefined,
        images: mode.inputs.images?.length
          ? Object.fromEntries(
              mode.inputs.images.map((input) => [input.name, Array(input.min).fill(FRAME)]),
            )
          : undefined,
        advanced: {
          steps: model.steps.max,
          cfg: model.cfg.min,
          sampler: model.samplers[0],
          scheduler: model.schedulers[0],
        },
      }),
    ),
  );

describe('models.list', () => {
  it('answers every registered model in a shape the contract schema accepts', async () => {
    const models = await handModels();

    expect(models.map((model) => model.id)).toEqual(HAND);
    for (const model of models) {
      expect(ModelInfoSchema.safeParse(model).success).toBe(true);
      expect(model.aspects).toEqual(expect.arrayContaining([...ASPECT_PRESETS]));
      expect(model.profiles.filter((profile) => profile.default)).toHaveLength(1);
    }
  });

  it('lists a hand model only when its files are here: without them it is no default and no choice of the panel', async () => {
    const listed = await listModels();
    expect(listed.map((model) => model.id)).toEqual(['stub']);

    const all = await listModels({ missing: true });
    expect(all.find((model) => model.id === 'qwen-image-2.1')?.files).toMatchObject({
      installed: 'none',
    });
    expect(all.filter((model) => model.default === true).map((model) => model.id)).toEqual([
      'stub',
    ]);
  });

  it('offers only values the request check accepts for that model', async () => {
    const adapters = buildAdapterRegistry({ mode: 'dev' });
    for (const model of await handModels()) {
      const manifest = adapters.get(model.id)?.manifest;
      if (manifest === undefined) {
        throw new Error(`no adapter for ${model.id}`);
      }
      for (const request of requestsFor(model)) {
        expect(validateRequest(request, manifest)).toEqual([]);
      }
    }
  });
});
