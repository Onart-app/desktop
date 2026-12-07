import { describe, expect, it } from 'vitest';

import { nextFocus } from './focus.ts';

import type { Focus } from './focus.ts';
import type { JobId } from '@onart/contracts';

const first = 'job_0000000001' as JobId;
const second = 'job_0000000002' as JobId;
/** The table's full blur, to read the share as pixels. */
const FULL = 24;

describe('the picture’s focus', () => {
  it('has the full blur at the start, half of it at the middle and none at the end', () => {
    expect(nextFocus(null, first, 0).left * FULL).toBe(24);
    expect(nextFocus(null, first, 0.5).left * FULL).toBe(12);
    expect(nextFocus(null, first, 1).left * FULL).toBe(0);
  });

  it('has the full blur before the engine counts', () => {
    expect(nextFocus(null, first, null).left).toBe(1);
  });

  it('never grows while one frame is in front: a report with no count, or a lower one, keeps the last value', () => {
    const late: Focus = nextFocus(nextFocus(null, first, 0.2), first, 0.8);
    expect(late.left).toBeCloseTo(0.2, 10);
    expect(nextFocus(late, first, null)).toBe(late);
    expect(nextFocus(late, first, 0.5)).toBe(late);
    expect(nextFocus(late, first, 0.9).left).toBeCloseTo(0.1, 10);
  });

  it('starts at the full blur again for a new frame in front', () => {
    const late = nextFocus(null, first, 0.95);
    expect(nextFocus(late, second, null).left).toBe(1);
    expect(nextFocus(late, second, 0.1).left).toBeCloseTo(0.9, 10);
  });

  it('keeps the progress within its range', () => {
    expect(nextFocus(null, first, 1.4).left).toBe(0);
    expect(nextFocus(null, first, -1).left).toBe(1);
  });
});
