import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { createOnartIntro } from '../../apps/web/src/shared/lib/motion/onart-intro.ts';
import { MASTER_PATHS } from '../../apps/web/src/shared/ui/c-onart-mark/master-paths.ts';
import { renderStartIntro } from './render.ts';

const ROOT = join(import.meta.dirname, '..', '..');
const generated = renderStartIntro();
const css = /START_INTRO_CSS: string = \[\n([\s\S]*)\n\]\.join/.exec(generated)?.[1] ?? '';
const rules = css
  .split('\n')
  .map((line) => line.trim().replace(/^'/, '').replace(/',$/, ''))
  .join('');

/** The body of the keyframes rule `name`. */
function keyframesOf(name: string): string {
  const start = rules.indexOf(`@keyframes ${name}{`);
  expect(start).toBeGreaterThanOrEqual(0);
  const open = rules.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < rules.length; i++) {
    if (rules[i] === '{') depth++;
    if (rules[i] === '}' && --depth === 0) return rules.slice(open + 1, i);
  }
  throw new Error(`@keyframes ${name} is not closed`);
}

describe('the start page intro', () => {
  it('is the committed file: rerun `node scripts/draw-start-intro.ts` when the motion or the master changes', () => {
    const committed = readFileSync(
      join(ROOT, 'apps', 'shell', 'src', 'start-intro.generated.ts'),
      'utf8',
    );
    expect(committed).toBe(generated);
  });

  it('ends on the master’s five paths verbatim, the O even-odd', () => {
    const [n, a, r, t, o] = MASTER_PATHS;
    const still = /<g class="still">(.*?)<\/g>/.exec(generated)?.[1] ?? '';
    expect(still).toBe(
      `<path d="${n ?? ''}"/><path d="${a ?? ''}"/><path d="${r ?? ''}"/><path d="${t ?? ''}"/>` +
        `<path fill-rule="evenodd" clip-rule="evenodd" d="${o ?? ''}"/>`,
    );
    expect(keyframesOf('intro-still')).toContain('100%{visibility:visible}');
    expect(keyframesOf('intro-run')).toContain('100%{visibility:hidden}');
  });

  it('samples the body at 120 Hz with the SPA’s own frames, stepped', () => {
    const intro = createOnartIntro(MASTER_PATHS);
    const body = keyframesOf('intro-body');
    for (const k of [0, 48, 144, 200, 285]) {
      const t = (k * 1000) / 120;
      const scene = intro.render(t);
      if (scene.final) throw new Error('final too early');
      expect(body).toContain(`d:path("${scene.bodyD}")`);
    }
    expect(body.match(/animation-timing-function:step-end/g)?.length).toBeGreaterThan(100);
    expect(body).not.toContain('animation-timing-function:linear');
  });
});
