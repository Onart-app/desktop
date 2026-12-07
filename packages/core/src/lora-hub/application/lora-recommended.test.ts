import { describe, expect, it } from 'vitest';

import { describeModel } from '../../generation/index.ts';
import {
  FITTING_HEADER,
  HUB_MODEL,
  HUB_ROOT,
  makeHubWorld,
  qwenLikeHeader,
} from '../../testing/index.ts';
import { makeLoraRecommended } from './lora-recommended.ts';

const ID = 'owner/Ink-Repo';
const README = [
  'Dark ink-wash style.',
  'Strength: 0.5',
  'Steps: 12, CFG 3',
  'Sampler: euler, scheduler: simple',
  'Trained for 3000 steps.',
].join('\n');

const never = (): never => {
  throw new Error('missing');
};

type World = ReturnType<typeof makeHubWorld>;

/** A repo downloaded the way the server does it, its file placed with `header` (default: one with no metadata). */
const download = async (w: World, header: unknown = FITTING_HEADER): Promise<string> => {
  w.seed({ id: ID, detailed: { instancePrompt: 'inkwash' }, readme: README });
  await w.list({ model: HUB_MODEL });
  const plan = await w.plan({ model: HUB_MODEL, repo: ID, path: 'lora.safetensors' });
  if (plan.kind !== 'ready') {
    throw new Error('not ready');
  }
  w.origins.put(plan.origin);
  const path = `${HUB_ROOT}\\loras\\${plan.plan.catalogName}`;
  w.files.put(path, { header, content: 'x', sizeBytes: 1000 });
  w.catalog.rememberHash(path, plan.origin.sha256);
  await w.catalog.settled();
  return plan.plan.catalogName;
};

const recommendedOf = (w: World) =>
  makeLoraRecommended({
    catalog: w.catalog,
    manifests: w.manifests,
    origins: w.origins,
    cache: w.cache,
    describe: describeModel,
  });

describe('makeLoraRecommended', () => {
  it('reads the card’s lines with their source and the effective trigger words, and nothing of the training', async () => {
    const w = makeHubWorld();
    const name = await download(w);

    const result = await recommendedOf(w)({ model: HUB_MODEL, name });

    expect(result).toMatchObject({
      name,
      strength: {
        value: 0.5,
        source: 'readme',
        line: expect.stringContaining('Strength: 0.5') as unknown,
      },
      steps: { value: 12, source: 'readme' },
      cfg: { value: 3, source: 'readme' },
      triggerWords: ['inkwash'],
      triggerSource: 'card',
    });
  });

  it('the header’s value wins over the card’s and carries the source file', async () => {
    const w = makeHubWorld();
    const header = qwenLikeHeader({ metadata: { recommended_strength: '0.9' } });
    const name = await download(w, header);

    const result = await recommendedOf(w)({ model: HUB_MODEL, name });

    expect(result.strength).toEqual({
      value: 0.9,
      source: 'file',
      line: 'recommended_strength: 0.9',
    });
    expect(result.steps?.source).toBe('readme');
  });

  it('answers NOT_FOUND for a LoRA that is not installed and for an unknown model', async () => {
    const w = makeHubWorld();
    await download(w);
    const recommended = recommendedOf(w);

    await expect(
      recommended({ model: HUB_MODEL, name: 'ghost.safetensors' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(recommended({ model: 'nope', name: 'ghost.safetensors' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('carries no trigger word that was only guessed from the examples', async () => {
    const w = makeHubWorld();
    const name = await download(w);
    const [entry] = await w.catalog.list(w.manifests(HUB_MODEL));
    const guessed = {
      ...(entry ?? never()),
      triggerWords: ['A photo of a woman'],
      triggerSource: 'examples' as const,
    };
    const recommended = makeLoraRecommended({
      catalog: { list: () => Promise.resolve([guessed]), recommended: () => Promise.resolve({}) },
      manifests: w.manifests,
      origins: w.origins,
      cache: w.cache,
      describe: describeModel,
    });

    expect(await recommended({ model: HUB_MODEL, name })).toMatchObject({
      triggerWords: [],
      triggerSource: null,
    });
  });
});
