import { describe, expect, it } from 'vitest';

import { COVER_FADE, COVER_HOLD, coverFrame } from '../../../../shared/lib/index.ts';
import { wallView } from './wall-view.ts';

const BOX = { width: 432, height: 604 };

describe('wallView', () => {
  it('stands one wallpaper while it stays, and a second over it, fading in, during the change', () => {
    const standing = wallView(coverFrame(1000, 5), BOX);
    expect(standing).toHaveLength(1);
    expect(standing[0]?.opacity).toBe(1);

    const changing = wallView(coverFrame(COVER_HOLD + COVER_FADE / 2, 5), BOX);
    expect(changing.map((layer) => layer.index)).toEqual([0, 1]);
    expect(changing[0]?.opacity).toBe(1);
    expect(changing[1]?.opacity).toBeLessThan(1);
    expect(changing[1]?.transform).toMatch(/^translate\(.+\) rotate\(.+\) scale\(.+\)$/);
  });
});
