import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { ZOOM_KEYS, ZOOM_STEPS, steppedZoom, storedZoom, zoomKeyOf } from './zoom.ts';

import type { ZoomAction } from './bridge.ts';

/** The keys sheet's source, read as text: its `window-zoom` rows list the chords the shell hears. */
const sheet = readFileSync(
  fileURLToPath(new URL('../../web/src/shared/lib/shortcuts.ts', import.meta.url)),
  'utf8',
);

/** The chords the sheet lists in the row `id`. */
const listed = (id: string): string[] => {
  const row = new RegExp(`'${id}': \\[[^{]*\\{ 'window-zoom': \\[([^\\]]*)\\]`).exec(sheet);
  if (row?.[1] === undefined) throw new Error(`the keys sheet has no window-zoom row ${id}`);
  return [...row[1].matchAll(/'([^']+)'/g)].map((chord) => chord[1] ?? '');
};

const key = (
  code: string,
  mods: { shift?: boolean; alt?: boolean; meta?: boolean; control?: boolean } = {},
) => ({
  code,
  control: mods.control ?? true,
  shift: mods.shift ?? false,
  alt: mods.alt ?? false,
  meta: mods.meta ?? false,
});

describe('the zoom keys', () => {
  it('read Ctrl with the main row or the numpad, and Shift where it types the sign', () => {
    expect(zoomKeyOf(key('Equal'))).toBe('in');
    expect(zoomKeyOf(key('Equal', { shift: true }))).toBe('in');
    expect(zoomKeyOf(key('NumpadAdd'))).toBe('in');
    expect(zoomKeyOf(key('Minus'))).toBe('out');
    expect(zoomKeyOf(key('NumpadSubtract'))).toBe('out');
    expect(zoomKeyOf(key('Digit0'))).toBe('reset');
    expect(zoomKeyOf(key('Numpad0'))).toBe('reset');
  });

  it('read nothing else: no Ctrl, another modifier, or another key', () => {
    expect(zoomKeyOf(key('Equal', { control: false }))).toBeUndefined();
    expect(zoomKeyOf(key('Equal', { alt: true }))).toBeUndefined();
    expect(zoomKeyOf(key('Equal', { meta: true }))).toBeUndefined();
    expect(zoomKeyOf(key('Digit0', { shift: true }))).toBeUndefined();
    expect(zoomKeyOf(key('KeyS'))).toBeUndefined();
  });
});

describe('the zoom steps', () => {
  it('move one step, stop at the ends and go back to 100 % on reset', () => {
    expect(steppedZoom(1, 'in')).toBe(1.1);
    expect(steppedZoom(1, 'out')).toBe(0.9);
    expect(steppedZoom(ZOOM_STEPS.at(-1) ?? 1, 'in')).toBe(ZOOM_STEPS.at(-1));
    expect(steppedZoom(ZOOM_STEPS[0] ?? 1, 'out')).toBe(ZOOM_STEPS[0]);
    expect(steppedZoom(2, 'reset')).toBe(1);
  });

  it('start from the nearest step when the factor is not one', () => {
    expect(steppedZoom(1.12, 'in')).toBe(1.25);
  });
});

describe('the remembered zoom', () => {
  it('reads a factor, snaps an odd one to a step, and takes anything else for 100 %', () => {
    expect(storedZoom('{"factor":1.5}')).toBe(1.5);
    expect(storedZoom('{"factor":1.52}')).toBe(1.5);
    expect(storedZoom('{"factor":99}')).toBe(3);
    expect(storedZoom('{"factor":"big"}')).toBe(1);
    expect(storedZoom('[]')).toBe(1);
    expect(storedZoom('nope')).toBe(1);
    expect(storedZoom(undefined)).toBe(1);
  });
});

describe('the zoom chords', () => {
  const ROWS: Readonly<Record<ZoomAction, string>> = {
    in: 'zoom-in',
    out: 'zoom-out',
    reset: 'zoom-reset',
  };

  it('are the ones the keys sheet lists, row for row: nothing listed is deaf and nothing heard is unlisted', () => {
    for (const [action, id] of Object.entries(ROWS) as [ZoomAction, string][]) {
      const heard = Object.entries(ZOOM_KEYS)
        .filter(([, found]) => found.action === action)
        .flatMap(([code, found]) => [
          `Ctrl+${code}`,
          ...(found.withShift ? [`Ctrl+Shift+${code}`] : []),
        ]);
      expect(heard.toSorted()).toEqual(listed(id).toSorted());
      for (const chord of listed(id)) {
        const parts = chord.split('+');
        const shell = {
          code: parts.at(-1) ?? '',
          control: parts.includes('Ctrl'),
          shift: parts.includes('Shift'),
          alt: false,
          meta: false,
        };
        expect(zoomKeyOf(shell)).toBe(action);
      }
    }
  });
});
