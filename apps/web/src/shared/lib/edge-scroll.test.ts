import { afterEach, describe, expect, it, vi } from 'vitest';
import { effectScope } from 'vue';

import { EDGE_SPEED, EDGE_ZONE, edgeStep, useEdgeScroll } from './edge-scroll.ts';

const AREA = { left: 100, right: 500, top: 50, bottom: 650 };

describe('edgeStep', () => {
  it('scrolls nothing in the middle of the area or beside it', () => {
    expect(edgeStep({ x: 300, y: 350 }, AREA)).toBe(0);
    expect(edgeStep({ x: 50, y: 60 }, AREA)).toBe(0);
    expect(edgeStep({ x: 550, y: 640 }, AREA)).toBe(0);
  });

  it('scrolls up near the top and down near the bottom, faster the nearer the edge, at the most at and past it', () => {
    const slow = edgeStep({ x: 300, y: AREA.top + EDGE_ZONE - 5 }, AREA);
    const fast = edgeStep({ x: 300, y: AREA.top + 5 }, AREA);
    expect(slow).toBeLessThan(0);
    expect(fast).toBeLessThan(slow);
    expect(edgeStep({ x: 300, y: AREA.top - 80 }, AREA)).toBe(-EDGE_SPEED);
    expect(edgeStep({ x: 300, y: AREA.bottom + 80 }, AREA)).toBe(EDGE_SPEED);
    expect(edgeStep({ x: 300, y: AREA.bottom - 5 }, AREA)).toBeGreaterThan(0);
  });
});

describe('useEdgeScroll', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('keeps scrolling while the pointer rests near the edge, and stops with the drag', () => {
    const frames: (() => void)[] = [];
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => frames.push(run));
    vi.stubGlobal('cancelAnimationFrame', () => {
      frames.length = 0;
    });
    const el = document.createElement('div');
    el.getBoundingClientRect = () => ({
      ...AREA,
      width: 400,
      height: 600,
      x: 100,
      y: 50,
      toJSON: () => ({}),
    });
    const scope = effectScope();
    const edge = scope.run(() => useEdgeScroll(() => el));
    if (edge === undefined) {
      throw new Error('a scope runs');
    }

    edge.aim(300, AREA.bottom - 2);
    frames.shift()?.();
    frames.shift()?.();
    expect(el.scrollTop).toBe(2 * EDGE_SPEED);

    edge.stop();
    expect(frames).toHaveLength(0);
    scope.stop();
  });
});
