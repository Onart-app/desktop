import { beforeEach, describe, expect, it } from 'vitest';

import {
  claimTooltip,
  noteTooltipClosed,
  releaseTooltip,
  resetTooltipState,
  TOOLTIP_DELAY_MS,
  TOOLTIP_WARM_MS,
  tooltipDelay,
} from './hover-state.ts';

beforeEach(resetTooltipState);

describe('tooltip delay', () => {
  it('waits the full delay when cold', () => {
    expect(tooltipDelay(10_000)).toBe(TOOLTIP_DELAY_MS);
  });

  it('shows at once right after another tooltip closed, then cools down', () => {
    noteTooltipClosed(10_000);
    expect(tooltipDelay(10_000 + TOOLTIP_WARM_MS - 1)).toBe(0);
    expect(tooltipDelay(10_000 + TOOLTIP_WARM_MS)).toBe(TOOLTIP_DELAY_MS);
  });
});

describe('one tooltip at a time', () => {
  it('takes the open one down when another opens, and forgets one that closed itself', () => {
    const closed: string[] = [];
    const first = (): void => {
      closed.push('first');
    };
    const second = (): void => {
      closed.push('second');
    };
    claimTooltip(first);
    claimTooltip(second);
    expect(closed).toEqual(['first']);
    releaseTooltip(second);
    claimTooltip(first);
    expect(closed).toEqual(['first']);
  });
});
