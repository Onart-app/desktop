import { describe, expect, it } from 'vitest';

import { useDiscarding } from './discarding.ts';

import type { FrameId } from '@onart/contracts';

const A = 'frm_0000000001' as FrameId;
const B = 'frm_0000000002' as FrameId;

describe('useDiscarding', () => {
  it('hides a frame from the gallery and from the history at once, and shows it again', () => {
    const { discarding, tiles, hide, show } = useDiscarding();
    hide([A]);
    expect([...discarding.value]).toEqual([A]);
    expect([...tiles.value]).toEqual([A]);
    show([A]);
    expect(discarding.value.size).toBe(0);
    expect(tiles.value.size).toBe(0);
  });

  it('keeps the tile of a card whose version is deleted alone: the history draws the stub, the gallery nothing', () => {
    const { discarding, tiles, hide, show } = useDiscarding();
    hide([A], { versionOnly: true });
    hide([B]);
    expect([...discarding.value]).toEqual([A, B]);
    expect([...tiles.value]).toEqual([B]);
    show([A]);
    expect([...discarding.value]).toEqual([B]);
  });
});
