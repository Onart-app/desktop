import { describe, expect, it } from 'vitest';

import { actCause, attributeCause } from './causes.ts';

describe('attributeCause', () => {
  it('names pressure only for an idle part of ours that lost VRAM while other programs grew', () => {
    const at = '2026-10-24T10:20:00.000Z';
    const idleAct = actCause('idle', at);

    expect(attributeCause({ act: undefined, vramDropMb: 600, othersGrowthMb: 100, at })).toEqual({
      kind: 'pressure',
      at,
    });
    expect(attributeCause({ act: idleAct, vramDropMb: 600, othersGrowthMb: 100, at })).toEqual(
      idleAct,
    );
    expect(attributeCause({ act: undefined, vramDropMb: 600, othersGrowthMb: 0, at })).toEqual({
      kind: 'job',
      at,
    });
    expect(attributeCause({ act: undefined, vramDropMb: 511, othersGrowthMb: 100, at })).toEqual({
      kind: 'job',
      at,
    });
  });
});
