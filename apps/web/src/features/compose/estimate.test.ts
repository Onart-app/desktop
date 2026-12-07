import { describe, expect, it } from 'vitest';

import { estimateSeconds, renderRate } from './estimate.ts';

import type { TimedFrame } from './estimate.ts';

const frame = (over: Partial<TimedFrame> = {}): TimedFrame => ({
  model: 'qwen',
  width: 1000,
  height: 1000,
  steps: 20,
  cfg: 1,
  timings: { queueMs: 0, runMs: 20_000 },
  ...over,
});

describe('renderRate', () => {
  it('is seconds per step per megapixel: 20 s for 20 steps of 1 MP is 1', () => {
    expect(renderRate([frame()], 'qwen')).toBe(1);
  });

  it('counts a cfg other than 1 as two passes', () => {
    expect(renderRate([frame({ cfg: 2.5, timings: { queueMs: 0, runMs: 40_000 } })], 'qwen')).toBe(
      1,
    );
  });

  it('takes the median of the frames of the model and skips cached ones', () => {
    const frames = [
      frame({ timings: { queueMs: 0, runMs: 10_000 } }),
      frame({ timings: { queueMs: 0, runMs: 0 } }),
      frame({ model: 'other', timings: { queueMs: 0, runMs: 99_000 } }),
      frame({ timings: { queueMs: 0, runMs: 20_000 } }),
      frame({ timings: { queueMs: 0, runMs: 60_000 } }),
    ];
    expect(renderRate(frames, 'qwen')).toBe(1);
    expect(renderRate(frames.slice(0, 1), 'qwen')).toBe(0.5);
  });

  it('is null without a frame to learn from', () => {
    expect(renderRate([], 'qwen')).toBeNull();
    expect(renderRate([frame({ model: 'other' })], 'qwen')).toBeNull();
  });
});

describe('estimateSeconds', () => {
  const plan = { steps: 20, cfg: 1, longSide: 1000, count: 1 };

  it('scales with steps, area, cfg and count', () => {
    expect(estimateSeconds(1, plan)).toBe(20);
    expect(estimateSeconds(1, { ...plan, count: 4 })).toBe(80);
    expect(estimateSeconds(1, { ...plan, cfg: 2.5 })).toBe(40);
  });

  it("renders the area of the size on screen instead of the profile's square", () => {
    expect(estimateSeconds(1, { ...plan, size: { width: 2000, height: 500 } })).toBe(20);
    expect(estimateSeconds(1, { ...plan, size: { width: 500, height: 500 } })).toBe(5);
  });

  it('is at least one second', () => {
    expect(estimateSeconds(0.001, plan)).toBe(1);
  });
});
