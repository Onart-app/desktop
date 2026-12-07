import { describe, expect, it } from 'vitest';
import { UPSCALE_MAX_SIDE } from '@onart/contracts';

import { longSideWords, readLongSide, upscaleMenuEntries } from './upscale-menu.ts';

const frame = { width: 1024, height: 768 };

describe('the typed long side', () => {
  it('reads a whole number above the frame, and says why when it cannot run', () => {
    expect(readLongSide(' 3000 ', [frame])).toEqual({ size: { longSide: 3000 } });
    expect(readLongSide('12x', [frame])).toEqual({ refusal: longSideWords().notNumber });
    expect(readLongSide('99999', [frame])).toEqual({
      refusal: longSideWords().tooBig(UPSCALE_MAX_SIDE),
    });
    expect(readLongSide('1000', [frame])).toEqual({ refusal: longSideWords().notAbove(1024) });
    expect(readLongSide('1000', [frame, frame])).toEqual({ refusal: longSideWords().notAboveAny });
    // one frame of the selection can take it: the rest are skipped by the act, not refused here
    expect(readLongSide('1000', [frame, { width: 512, height: 512 }])).toEqual({
      size: { longSide: 1000 },
    });
  });

  it('offers only the factors some frame can take', () => {
    const rows = (frames: Parameters<typeof upscaleMenuEntries>[0]) =>
      upscaleMenuEntries(frames, () => Promise.resolve(true))
        .filter((entry) => typeof entry !== 'string' && 'value' in entry)
        .map((entry) => (entry as { value: string }).value);
    expect(rows([frame])).toEqual(['scale:2', 'scale:4', 'long-side']);
    expect(rows([{ width: 7000, height: 100 }])).toEqual(['scale:2', 'long-side']);
    expect(
      rows([
        { width: 9000, height: 100 },
        { width: 20000, height: 10 },
      ]),
    ).toEqual(['long-side']);
  });
});
