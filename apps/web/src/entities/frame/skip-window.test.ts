import { describe, expect, it } from 'vitest';

import { fakeJob } from '../../testing/fake-gallery.ts';
import { skipOffered } from './skip-window.ts';

const running = (step: number, over: Record<string, unknown> = {}) =>
  fakeJob({
    state: 'running',
    progress: { phase: 'running', step, steps: 25, skippable: true, ...over },
  });

describe('skipOffered', () => {
  it('offers the skip from the first finished step to the last but two, and not at step 0 or on the last steps', () => {
    expect(skipOffered(running(0))).toBe(false);
    expect(skipOffered(running(1))).toBe(true);
    expect(skipOffered(running(3))).toBe(true);
    expect(skipOffered(running(23))).toBe(true);
    expect(skipOffered(running(24))).toBe(false);
    expect(skipOffered(running(25))).toBe(false);
  });

  it('offers nothing while the graph cannot stop, the job does not run or no step is counted', () => {
    expect(skipOffered(running(3, { skippable: false }))).toBe(false);
    expect(skipOffered(fakeJob({ state: 'queued', progress: running(3).progress }))).toBe(false);
    expect(skipOffered(fakeJob({ state: 'running' }))).toBe(false);
    expect(
      skipOffered(fakeJob({ state: 'running', progress: { phase: 'loading', skippable: true } })),
    ).toBe(false);
  });
});
