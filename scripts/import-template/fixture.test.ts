import { describe, expect, it } from 'vitest';

import { LOADERS, specClasses } from '../../packages/core/src/template-catalog/index.ts';
import { loadFixture } from './testing.ts';

describe('the committed fixture', () => {
  const fixture = loadFixture();

  it("is the pinned engine's answer with a spec for every allow-listed class it has", () => {
    expect(fixture.comfyui).toBe('0.44.2');
    expect(Object.keys(fixture.specs)).toEqual(specClasses(fixture.classes));
    for (const loader of Object.keys(LOADERS)) {
      expect(fixture.specs[loader]).toBeDefined();
    }
    expect(fixture.classes).toEqual([...fixture.classes].sort());
  });

  it('keeps the input order of KSampler, which names the widget values', () => {
    const required = Object.keys(fixture.specs.KSampler?.input.required ?? {});
    expect(required).toEqual([
      'model',
      'seed',
      'steps',
      'cfg',
      'sampler_name',
      'scheduler',
      'positive',
      'negative',
      'latent_image',
      'denoise',
    ]);
  });
});
