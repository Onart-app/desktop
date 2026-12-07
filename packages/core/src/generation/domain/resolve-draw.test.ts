import { describe, expect, it } from 'vitest';

import { makeFakeAdapter } from '../../testing/index.ts';
import { resolveRequest } from './resolve-request.ts';

import type { GenerationRequest } from '@onart/contracts';

const { manifest } = makeFakeAdapter();

const REQUEST: GenerationRequest = {
  projectId: 'prj_0000000001',
  threadId: 'thr_0000000001',
  model: 'fake-model',
  mode: 't2i',
  prompt: 'a yellow coin',
};

const resolve = (request: Partial<GenerationRequest> = {}, limits = manifest.limits) => {
  const resolution = resolveRequest({
    request: { ...REQUEST, ...request },
    manifest: { ...manifest, limits },
    adapterVersion: 'x',
    images: { refs: [] },
    loras: [],
  });
  return { warnings: resolution.warnings, job: resolution.job(7, 'job_0000000001') };
};

describe('resolveRequest: the frame and the box the engine draws it in', () => {
  it('keeps an explicit size exactly and draws it in the grid box that covers it (the fake model draws in 8s)', () => {
    const odd = resolve({ aspect: { width: 501, height: 333 } });
    expect(odd.job).toMatchObject({
      width: 501,
      height: 333,
      draw: { width: 504, height: 336, left: 1, top: 1 },
    });
    expect(odd.warnings).toEqual([]);

    const onGrid = resolve({ aspect: { width: 504, height: 336 } });
    expect(onGrid.job).toMatchObject({ width: 504, height: 336 });
    expect(onGrid.job).not.toHaveProperty('draw');
    expect(onGrid.warnings).toEqual([]);

    // a side past the limits is moved in, and that is said
    const huge = resolve({ aspect: { width: 5000, height: 333 } });
    expect(huge.job).toMatchObject({ width: 1024, height: 333 });
    expect(huge.warnings).toEqual([expect.stringContaining('adjusted to 1024×333')]);

    // a ratio scaled into the limits as a whole is no bend: no warning
    const wide = resolve({ aspect: '16:1' });
    expect(wide.job).toMatchObject({ width: 1024, height: 64 });
    expect(wide.warnings).toEqual([]);

    // 64:1 cannot keep both sides inside the limits: the short side is clamped, and that is said
    const extreme = resolve({ aspect: '64:1' });
    expect(extreme.job).toMatchObject({ width: 1024, height: 64 });
    expect(extreme.warnings).toEqual([expect.stringContaining('limits')]);
  });

  it('gives a tile at an area its exact ratio, and the frame the engine cuts from a 16-grid box', () => {
    const roomy = { minSide: 256, maxSide: 2048, multipleOf: 16 };
    const { job, warnings } = resolve({ aspect: '16:9', size: 1440 }, roomy);

    expect(job).toMatchObject({
      width: 1920,
      height: 1080,
      draw: { width: 1920, height: 1088, left: 0, top: 4 },
    });
    expect(warnings).toEqual([]);
  });
});
