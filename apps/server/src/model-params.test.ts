import { stubAdapter } from '@onart/stub';
import { makeAdapterRegistry } from '@onart/core';
import { describe, expect, it } from 'vitest';

import { effectiveRegistry } from './model-params.ts';
import { qwenImage21Adapter } from './testing/qwen-adapter.ts';

const plain = makeAdapterRegistry([qwenImage21Adapter, stubAdapter]);

describe('effectiveRegistry', () => {
  it('hands out the adapters themselves while no model has parameters (Qwen is untouched)', () => {
    const effective = effectiveRegistry(plain, () => ({}));
    expect(effective.get('qwen-image-2.1')).toBe(qwenImage21Adapter);
    expect(effective.list()).toEqual([qwenImage21Adapter, stubAdapter]);
    expect(effective.get('nobody')).toBeUndefined();
  });

  it('lays the values of a model over its manifest, reading them at each call, and leaves the others alone', () => {
    let params: Record<string, object> = {};
    const effective = effectiveRegistry(plain, () => params);
    expect(effective.get('qwen-image-2.1')?.manifest.defaults.sampler).toBe(
      qwenImage21Adapter.manifest.defaults.sampler,
    );
    params = { 'qwen-image-2.1': { sampler: 'heun', profiles: { standard: { steps: 30 } } } };
    const qwen = effective.get('qwen-image-2.1');
    expect(qwen?.manifest.defaults.sampler).toBe('heun');
    expect(qwen?.manifest.profiles.standard.steps).toBe(30);
    expect(effective.get('stub')).toBe(stubAdapter);
    expect(effective.list()[0]?.manifest.defaults.sampler).toBe('heun');
    // the plain registry still carries the recommended values
    expect(plain.get('qwen-image-2.1')?.manifest.defaults.sampler).toBe(
      qwenImage21Adapter.manifest.defaults.sampler,
    );
  });
});
