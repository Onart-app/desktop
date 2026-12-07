import { describe, expect, it } from 'vitest';

import { splitBySize, upscaleBlock } from './upscale-size.ts';

describe('what a size does to a frame', () => {
  it('runs a factor, refuses a typed side at or below the frame and a result past what the resize takes', () => {
    const frame = { width: 1024, height: 768 };
    expect(upscaleBlock({ scale: 2 }, frame)).toBeNull();
    expect(upscaleBlock({ longSide: 1024 }, frame)).toBe('small');
    expect(upscaleBlock({ longSide: 1025 }, frame)).toBeNull();
    expect(upscaleBlock({ scale: 4 }, { width: 5000, height: 100 })).toBe('big');
  });

  it('leaves out the frames a size has nothing to do on and keeps the ones whose size is not known', () => {
    const sizes: Record<string, { width: number; height: number }> = {
      a: { width: 4096, height: 4096 },
      b: { width: 512, height: 512 },
    };
    expect(splitBySize(['a', 'b', 'c'], { longSide: 3000 }, (id) => sizes[id])).toEqual({
      fit: ['b', 'c'],
      small: 1,
      big: 0,
    });
  });
});
