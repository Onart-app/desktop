import { describe, expect, it } from 'vitest';

import { planPostProcess, procedureVersion } from './procedures.ts';

describe('planPostProcess upscale-2048', () => {
  it.each([
    [
      { width: 1024, height: 1024 },
      { width: 2048, height: 2048 },
    ],
    [
      { width: 1024, height: 1280 },
      { width: 1638, height: 2048 },
    ],
    [
      { width: 1280, height: 720 },
      { width: 2048, height: 1152 },
    ],
    [
      { width: 768, height: 1344 },
      { width: 1170, height: 2048 },
    ],
    [
      { width: 2047, height: 100 },
      { width: 2048, height: 100 },
    ],
    [
      { width: 1024, height: 1 },
      { width: 2048, height: 2 },
    ],
  ])('%j → %j', (source, target) => {
    expect(planPostProcess('upscale-2048', source)).toEqual({ kind: 'ok', target });
  });

  it.each([
    { width: 2048, height: 512 },
    { width: 512, height: 3000 },
  ])('refuses a frame whose long side is 2048 or more: %j', (source) => {
    const plan = planPostProcess('upscale-2048', source);
    expect(plan.kind).toBe('refused');
  });
});

describe('planPostProcess upscale', () => {
  const plan = (
    source: { width: number; height: number },
    size: Parameters<typeof planPostProcess>[2],
  ) => planPostProcess('upscale', source, size);

  it('makes the same picture as upscale-2048 where the sizes meet, and any other size by the aspect', () => {
    const square = { width: 1024, height: 1024 };
    expect(plan(square, { scale: 2 })).toEqual(planPostProcess('upscale-2048', square));
    expect(plan({ width: 512, height: 512 }, { longSide: 2048 })).toEqual({
      kind: 'ok',
      target: { width: 2048, height: 2048 },
    });
    expect(plan({ width: 1000, height: 1500 }, { scale: 2 })).toEqual({
      kind: 'ok',
      target: { width: 2000, height: 3000 },
    });
    expect(plan({ width: 2048, height: 1024 }, { longSide: 4096 })).toEqual({
      kind: 'ok',
      target: { width: 4096, height: 2048 },
    });
  });

  it('refuses a long side that is not above the frame’s, a size past what the resize takes, and a missing size', () => {
    expect(plan({ width: 1024, height: 768 }, { longSide: 1024 }).kind).toBe('refused');
    expect(plan({ width: 9000, height: 100 }, { scale: 2 }).kind).toBe('refused');
    expect(plan({ width: 1024, height: 768 }, undefined).kind).toBe('refused');
  });
});

describe('planPostProcess cutout', () => {
  it.each([
    { width: 816, height: 1024 },
    { width: 3000, height: 2048 },
    { width: 64, height: 64 },
  ])('keeps the source size: %j', (source) => {
    expect(planPostProcess('cutout', source)).toEqual({ kind: 'ok', target: source });
  });
});

describe('planPostProcess whiten', () => {
  it('keeps the source size', () => {
    expect(planPostProcess('whiten', { width: 816, height: 1024 })).toEqual({
      kind: 'ok',
      target: { width: 816, height: 1024 },
    });
  });
});

describe('procedureVersion', () => {
  it('is a positive whole number', () => {
    expect(procedureVersion('upscale-2048')).toBeGreaterThanOrEqual(1);
  });
});
