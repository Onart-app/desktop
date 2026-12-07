import { describe, expect, it } from 'vitest';

import { LayoutBoxSchema } from './layout-boxes.ts';

describe('LayoutBoxSchema', () => {
  const box = { x: 0.1, y: 0.1, w: 0.2, h: 0.2, kind: 'object', words: 'a lamp' } as const;

  it('keeps only the part of a box that lies on the frame', () => {
    const parsed = LayoutBoxSchema.parse({ ...box, x: -0.25, y: 0.9, w: 0.75, h: 0.5 });

    expect(parsed).toMatchObject({ x: 0, y: 0.9, w: 0.5 });
    expect(parsed.h).toBeCloseTo(0.1);
  });

  it('refuses a box with no part on the frame', () => {
    expect(LayoutBoxSchema.safeParse({ ...box, x: 1.2 }).success).toBe(false);
  });
});
