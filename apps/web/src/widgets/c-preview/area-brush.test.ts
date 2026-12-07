import { describe, expect, it } from 'vitest';

import { BRUSH_MAX, BRUSH_MIN } from '../../shared/ui/index.ts';
import { stepBrush } from './area-brush.ts';

describe('stepBrush', () => {
  it('makes the tip a quarter bigger or smaller and moves at least a pixel at the small end', () => {
    expect(stepBrush(100, 1)).toBe(125);
    expect(stepBrush(100, -1)).toBe(80);
    expect(stepBrush(BRUSH_MIN + 1, 1)).toBeGreaterThan(BRUSH_MIN + 1);
  });

  it('stays within the kit’s range', () => {
    expect(stepBrush(BRUSH_MAX, 1)).toBe(BRUSH_MAX);
    expect(stepBrush(BRUSH_MIN, -1)).toBe(BRUSH_MIN);
  });
});
