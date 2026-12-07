import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { WORKSPACE_COLORS } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { compile, contrast, oklch, parseColour } from './colour-math.ts';
import type { Rgb } from './colour-math.ts';

const variables = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), 'variables.sass'),
  'utf8',
);

/** The surfaces a workspace colour stands on: the side panel, the bar and the menu's raised surface. */
const SURFACES = ['panel', 'bar', 'raised'] as const;

/** The themes, and the contrast each holds its tile against the surfaces and its glyph against the tile. */
const THEMES = [
  { name: 'dark', rule: ':root[data-theme=dark]', tile: 3, glyph: 7 },
  { name: 'light', rule: ':root[data-theme=light]', tile: 3, glyph: 4.5 },
] as const;

const themeCss = compile("@use 'theme';");

/** The colour of each property (named without `--color-`) one rule of the theme stylesheet writes. */
function colours(rule: string): Record<string, Rgb> {
  const at = themeCss.indexOf(`${rule} {`);
  const body = themeCss.slice(at, themeCss.indexOf('}', at));
  const found: Record<string, Rgb> = {};
  for (const [, name, value] of body.matchAll(/--color-([\w-]+):\s*([^;]+);/g)) {
    found[name ?? ''] = parseColour((value ?? '').trim()).rgb;
  }
  return found;
}

describe('the workspace colours', () => {
  it('are the contract’s, in hue order', () => {
    const listed = /^\$workspace-colors: (.*)$/m
      .exec(variables)?.[1]
      ?.split(', ')
      .map((name) => name.replaceAll("'", ''));
    expect(listed).toEqual([...WORKSPACE_COLORS]);
  });

  describe.each(THEMES)('in the $name theme', ({ rule, tile, glyph }) => {
    const table = colours(rule);

    /** A tone of the theme, by its workspace name. */
    function tone(name: string): Rgb {
      const rgb = table[`ws-${name}`];
      if (rgb === undefined) {
        throw new Error(`no workspace tone ${name} in ${rule}`);
      }
      return rgb;
    }

    it('each read the tile’s contrast on the panel, the bar and the menu’s raised surface', () => {
      for (const name of WORKSPACE_COLORS) {
        for (const surface of SURFACES) {
          const under = table[surface];
          expect(under, surface).toBeDefined();
          expect(
            contrast(tone(name), under ?? [0, 0, 0]),
            `${name} on ${surface}`,
          ).toBeGreaterThanOrEqual(tile);
        }
      }
    });

    it('carry the glyph at its contrast on every tile', () => {
      for (const name of WORKSPACE_COLORS) {
        expect(contrast(tone('glyph'), tone(name)), `the glyph on ${name}`).toBeGreaterThanOrEqual(
          glyph,
        );
      }
    });

    it('keep every neighbour at least .07 apart in OKLab and 30° apart in hue, so the tiles read apart', () => {
      const hues = WORKSPACE_COLORS.filter((name) => name !== 'grey').map((name) =>
        oklch(tone(name)),
      );
      for (const [i, one] of hues.entries()) {
        const next = hues[(i + 1) % hues.length];
        const name = `${String(WORKSPACE_COLORS[i])} to the next`;
        expect(
          Math.hypot(one.l - (next?.l ?? 0), one.a - (next?.a ?? 0), one.b - (next?.b ?? 0)),
          name,
        ).toBeGreaterThan(0.07);
        expect(((next?.h ?? 0) - one.h + 360) % 360, name).toBeGreaterThan(30);
      }
    });
  });
});
