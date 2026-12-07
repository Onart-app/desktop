import { describe, expect, it } from 'vitest';

import { DraftPatchSchema } from './draft.ts';

describe('a stored draft', () => {
  it('without boxes still parses, so a draft saved before the boxes is not lost', () => {
    const parsed = DraftPatchSchema.safeParse({ prompt: 'a cat', base: true });
    expect(parsed.success).toBe(true);
    expect(parsed.data).not.toHaveProperty('boxes');
  });

  it('keeps its boxes laid inside the frame, and an empty list', () => {
    const box = { x: 0.5, y: 0.2, w: 0.8, h: 0.3, kind: 'text', words: 'Hello' };
    const parsed = DraftPatchSchema.parse({ boxes: [box] });
    expect(parsed.boxes).toEqual([{ ...box, w: 0.5 }]);
    expect(DraftPatchSchema.parse({ boxes: [] }).boxes).toEqual([]);
  });
});
