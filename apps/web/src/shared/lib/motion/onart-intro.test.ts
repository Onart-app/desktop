import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { createOnartIntro } from './onart-intro.ts';
import { createIntroShape } from './onart-shape.ts';
import { INTRO_END } from './onart-timeline.ts';

const MASTER_SVG = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../../assets/onart-logo.svg'),
  'utf8',
);
/** The master's paths as the user exported them: `d` and whether the path fills even-odd. */
const masterFile = [...MASTER_SVG.matchAll(/<path\b([^>]*)\/>/g)].map((match) => ({
  d: /\sd="([^"]+)"/.exec(match[1] ?? '')?.[1] ?? '',
  evenodd: (match[1] ?? '').includes('fill-rule="evenodd"'),
}));

// the master as the user exported it, not through the generated copy (that one has its own test)
const MASTER_PATHS = masterFile.map((path) => path.d);
const intro = createOnartIntro(MASTER_PATHS);
const numbers = (d: string): number[] => (d.match(/-?\d*\.?\d+(?:e-?\d+)?/gi) ?? []).map(Number);

describe('the intro over the master', () => {
  it("ends on the master's own paths, verbatim, in the master file's order and fill rules", () => {
    expect(masterFile).toHaveLength(5);
    for (const t of [INTRO_END, INTRO_END + 1, 10_000]) {
      const scene = intro.render(t);
      expect(scene).toEqual({ final: true, paths: masterFile });
    }
    expect(intro.end).toBe(INTRO_END);
    // the O is last and the only even-odd path
    expect(intro.master.map((path) => path.evenodd)).toEqual([false, false, false, false, true]);
  });

  it('is a pure function of time: the same moment, the same frame, in any order', () => {
    const first = [0, 500, 1300, 1700, 2100, 2379].map((t) => intro.render(t));
    const again = [2379, 2100, 1700, 1300, 500, 0].map((t) => intro.render(t)).reverse();
    expect(again).toEqual(first);
  });

  it('refuses a master that does not have five paths', () => {
    expect(() => createOnartIntro(MASTER_PATHS.slice(1))).toThrow(/five paths/);
  });
});

describe('the intro shape', () => {
  const shape = createIntroShape(MASTER_PATHS.at(-1) ?? '');
  const master = MASTER_PATHS.at(-1) ?? '';

  it('at 36 wide is the master O: every number of its path, in order, rounded to four decimals', () => {
    const drawn = numbers(shape.bodyPath(36) + shape.knobPath(6, 1));
    const wanted = numbers(master).map((n) => Math.round(n * 10000) / 10000);
    // the body adds the straight joins between corners; the master's numbers stay in their order
    let from = 0;
    for (const n of wanted) {
      from = drawn.indexOf(n, from);
      expect(from, String(n)).toBeGreaterThanOrEqual(0);
      from++;
    }
  });

  it('makes a width change a change of shape: the box is the width by 36, its corners shrink with the radius', () => {
    const narrow = numbers(shape.bodyPath(10));
    const xs = narrow.filter((_, i) => i % 2 === 0);
    const ys = narrow.filter((_, i) => i % 2 === 1);
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([0, 10]);
    expect([Math.min(...ys), Math.max(...ys)]).toEqual([0, 36]);
    // the radius is half the width: the path starts one radius in from the left on the bottom edge
    expect(shape.bodyPath(10).startsWith('M5 36')).toBe(true);
    // wider than tall, the radius stays 18
    expect(shape.bodyPath(63).startsWith('M18 36')).toBe(true);
  });

  it('refuses an O without an outer contour and a counter, and a path it cannot read', () => {
    expect(() => createIntroShape('M0 0L1 1Z')).toThrow(/outer contour and counter/);
    expect(() => createIntroShape('M0 0C1 2 3Z')).toThrow(/numbers for «C»/);
    expect(() => createIntroShape('L1 1')).toThrow(/unexpected command/);
  });

  it('reads a command that repeats its arguments, and an exponent', () => {
    const odd = 'M0 0L1 2 3 4Z M5 5C1 1 1 1 1e-1 2 3 3 3 3 3 3Z';
    const oddShape = createIntroShape(odd);
    // the exponent is read as a number (1e-1 is 0.1), not cut at the «e»
    expect(numbers(oddShape.bodyPath(36) + oddShape.knobPath(6, 1))).toContain(0.1);
  });
});
