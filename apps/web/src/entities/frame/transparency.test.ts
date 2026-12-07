import { describe, expect, it } from 'vitest';

import { canHoldTransparency } from './transparency.ts';

describe('canHoldTransparency', () => {
  it('holds for a frame that says it has alpha', () => {
    expect(canHoldTransparency({ transparent: true })).toBe(true);
  });

  it('never holds for a frame that does not say so', () => {
    expect(canHoldTransparency({})).toBe(false);
    expect(canHoldTransparency({ transparent: false })).toBe(false);
    expect(canHoldTransparency({ transparent: undefined })).toBe(false);
  });
});
