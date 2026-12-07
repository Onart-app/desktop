import { RemoteJobPayloadSchema } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { openRouterAdapters } from './index.ts';

import type { RemoteCatalogModel, ResolvedJob } from '@onart/contracts';

const FLUX: RemoteCatalogModel = {
  id: 'black-forest-labs/flux.2-pro',
  name: 'FLUX.2 Pro',
  aspects: ['1:1', '16:9', '9:16'],
  size: { field: 'resolution', values: ['1K', '2K'] },
  seed: true,
  price: { amount: 0.03, unit: 'megapixel', currency: 'USD' },
};

const PLAIN: RemoteCatalogModel = {
  id: 'bytedance-seed/seedream-5-0-pro',
  name: 'Seedream',
  seed: false,
  price: { amount: 0.003, unit: 'image', currency: 'USD' },
};

/** The part of a resolved job a payload is built from. */
const jobOf = (width: number, height: number): ResolvedJob =>
  ({
    promptResolved: 'a coin',
    seed: 9,
    width,
    height,
    engine: 'openrouter',
    refs: [],
  }) as unknown as ResolvedJob;

/** The input the adapter of `model` builds for a frame of this size. */
const inputFor = (model: RemoteCatalogModel, width: number, height: number) => {
  const [adapter] = openRouterAdapters([model]);
  return RemoteJobPayloadSchema.parse(adapter?.buildJob(jobOf(width, height)).payload).input;
};

describe('the adapters of OpenRouter’s catalog', () => {
  it('map the frame to the aspect ratio, the size and the seed the model’s own list offers, and send nothing it does not', () => {
    expect(inputFor(FLUX, 1920, 1080)).toEqual({
      model: 'black-forest-labs/flux.2-pro',
      prompt: 'a coin',
      n: 1,
      output_format: 'png',
      aspect_ratio: '16:9',
      resolution: '2K',
      seed: 9,
    });
    expect(inputFor(PLAIN, 1920, 1080)).toEqual({
      model: 'bytedance-seed/seedream-5-0-pro',
      prompt: 'a coin',
      n: 1,
      output_format: 'png',
    });
  });

  it('offer a model that needs a reference only as an edit with the references it takes, and send the staged ones by name', () => {
    const KREA: RemoteCatalogModel = {
      id: 'krea/k3-edit',
      name: 'Krea K3 Edit',
      size: { field: 'resolution', values: ['1K', '2K'] },
      references: { min: 1, max: 8 },
      seed: false,
      price: { amount: 0.03, unit: 'image', currency: 'USD' },
    };
    const [adapter] = openRouterAdapters([KREA, { ...PLAIN, references: { min: 0, max: 4 } }]);
    const [open] = openRouterAdapters([{ ...PLAIN, references: { min: 0, max: 4 } }]);

    expect(adapter?.manifest.modes).toEqual({
      edit: { label: 'Edit', refs: { min: 1, max: 8 } },
    });
    expect(Object.keys(open?.manifest.modes ?? {})).toEqual(['t2i', 'edit']);
    const withRef = {
      ...jobOf(1000, 1000),
      mode: 'edit',
      refs: [{ ref: 'ast_1', sha256: 'a'.repeat(64), path: 'E:\\a.png', width: 8, height: 8 }],
    } as unknown as ResolvedJob;
    const built = RemoteJobPayloadSchema.parse(adapter?.buildJob(withRef).payload).input;
    expect(built).toMatchObject({ resolution: '1K', references: [expect.any(String)] });
  });

  it('give each model a remote manifest of its own id, and leave out a second model whose id folds to the same', () => {
    const adapters = openRouterAdapters([FLUX, { ...FLUX, id: 'Black-Forest-Labs/flux.2-pro' }]);

    expect(adapters.map((adapter) => adapter.manifest.id)).toEqual([
      'openrouter-black-forest-labs-flux.2-pro',
    ]);
    expect(adapters[0]?.manifest).toMatchObject({
      engine: 'openrouter',
      remote: { provider: 'openrouter', endpoint: 'black-forest-labs/flux.2-pro' },
      aspects: ['1:1', '16:9', '9:16'],
      features: { seed: true },
    });
  });
});
