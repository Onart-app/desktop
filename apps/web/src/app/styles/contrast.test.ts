import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { compile, contrast, lightness, parseColour } from './colour-math.ts';
import type { Colour, Rgb } from './colour-math.ts';

/** The themes of the base table, by the name `data-theme` carries. */
const THEMES = ['dark', 'light'] as const;
type Theme = (typeof THEMES)[number];

/** The surfaces of the table, from the bottom up, and what the context of each carries. */
const SURFACES = ['gallery', 'panel', 'bar', 'raised', 'nested', 'idea'] as const;
type Surface = (typeof SURFACES)[number];
type Part =
  | 'surface'
  | 'control'
  | 'control-hover'
  | 'control-pressed'
  | 'lit-hover'
  | 'row-hover'
  | 'row-pressed'
  | 'line'
  | 'track'
  | 'runner'
  | 'runner-hover';

/** Every role the standard names, as the Sass expression that makes it. */
const ROLES: Record<string, string> = {};
for (let k = 1; k <= 8; k++) {
  ROLES[`ramp-${String(k)}`] = `f.ramp(${String(k)})`;
}
for (const n of [0, 1, 2, 3, 4]) {
  ROLES[`level-${String(n)}`] = `f.level(${String(n)})`;
}
for (const n of [1, 2, 3, 4]) {
  ROLES[`line-${String(n)}`] = `f.line(${String(n)})`;
}
for (const n of [1, 2, 3]) {
  ROLES[`text-${String(n)}`] = `f.text-ink(${String(n)})`;
  ROLES[`icon-${String(n)}`] = `f.icon-ink(${String(n)})`;
}
for (const name of ['hover', 'pressed', 'drag']) {
  ROLES[`state-${name}`] = `f.state(${name})`;
  ROLES[`state-dark-${name}`] = `f.state-dark(${name})`;
}
for (const name of ['danger', 'success', 'warning']) {
  ROLES[name] = `f.signal(${name})`;
  ROLES[`${name}-backing`] = `f.signal(${name}, backing)`;
}
Object.assign(ROLES, {
  accent: 'f.accent()',
  'on-light': 'f.on-light()',
  shade: 'f.shade()',
  scrim: 'f.scrim()',
  overlay: 'f.overlay()',
});

/** The stylesheet that writes each theme's custom properties under its own `data-theme`. */
const themeCss = compile("@use 'theme';");

/** The page's global stylesheet, compiled as Vite does (the token files first): it adds the rule of a page that names no theme. */
const generalCss = compile(
  `@use 'variables' as *
@use 'functions' as *
@use 'mixins' as *
${readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), 'general.sass'), 'utf8')}`,
  'indented',
);

/** The custom properties (named without `--color-`) one rule of a stylesheet writes. */
function block(css: string, selector: string): Record<string, string> {
  const at = css.indexOf(`${selector} {`);
  if (at < 0) {
    throw new Error(`the stylesheet has no rule ${selector}`);
  }
  const body = css.slice(at, css.indexOf('}', at));
  const found: Record<string, string> = {};
  for (const [, name, value] of body.matchAll(/--color-([\w-]+):\s*([^;]+);/g)) {
    found[name ?? ''] = (value ?? '').trim();
  }
  return found;
}

/** Each theme's custom properties. */
const TABLES: Record<Theme, Record<string, string>> = {
  dark: block(themeCss, ':root[data-theme=dark]'),
  light: block(themeCss, ':root[data-theme=light]'),
};

/** A role's reference (`var(--color-text-1)`) as the colour the theme writes under that name. */
function themeColour(theme: Theme, reference: string): Colour {
  const name = /^var\(--color-([\w-]+)\)$/.exec(reference.trim())?.[1];
  const value = name === undefined ? undefined : TABLES[theme][name];
  if (value === undefined) {
    throw new Error(`${theme} has no property for ${reference}`);
  }
  return parseColour(value);
}

/** Every role as a custom property of `:root`, still the references the role functions answer. */
function compileRoles(): Record<string, string> {
  const body = Object.entries(ROLES)
    .map(([name, expression]) => `--${name}: #{${expression}};`)
    .join('\n');
  const css = compile(`@use 'functions' as f;\n:root {\n${body}\n}`);
  const found: Record<string, string> = {};
  for (const [, name, value] of css.matchAll(/--([\w-]+):\s*([^;]+);/g)) {
    found[name ?? ''] = (value ?? '').trim();
  }
  return found;
}

/** What `+surface(name)` writes: the background (`surface`) and each custom property of the context, per surface, as references. */
function compileContexts(): Record<Surface, Record<Part, string>> {
  const rules = SURFACES.map((name) => `.${name} { @include m.surface(${name}); }`).join('\n');
  const css = compile(`@use 'mixins' as m;\n${rules}`);
  const found = {} as Record<Surface, Record<Part, string>>;
  for (const [, name, block_] of css.matchAll(/\.(\w+) \{([^}]*)\}/g)) {
    const context = {} as Record<Part, string>;
    for (const [, property, value] of (block_ ?? '').matchAll(/([\w-]+):\s*([^;]+);/g)) {
      if (property === '--row-h') {
        continue; // the floating surfaces reset the row's height (row-height.test.ts): no colour
      }
      const part = property === 'background' ? 'surface' : (property ?? '').replace(/^--/, '');
      context[part as Part] = (value ?? '').trim();
    }
    found[name as Surface] = context;
  }
  return found;
}

const roleReferences = compileRoles();
const contextReferences = compileContexts();

/** The colour the colour-bearing parts of a surface are in a theme: its own grey, a control's fill, a lift, its line. */
function contextOf(theme: Theme): Record<Surface, Record<Part, Colour>> {
  const found = {} as Record<Surface, Record<Part, Colour>>;
  for (const surface of SURFACES) {
    const context = {} as Record<Part, Colour>;
    for (const [part, reference] of Object.entries(contextReferences[surface])) {
      context[part as Part] = themeColour(theme, reference);
    }
    found[surface] = context;
  }
  return found;
}

/** The colour theme writes the colour of the role as. */
function roleOf(theme: Theme, name: string): Colour {
  const reference = roleReferences[name];
  if (reference === undefined) {
    throw new Error(`no role ${name}`);
  }
  return themeColour(theme, reference);
}

/** The colour `top` shows at `alpha` over the opaque `under`. */
function over(under: Rgb, top: Rgb, alpha: number): Rgb {
  const [r, g, b] = under.map((v, i) => Math.round(v + alpha * ((top[i] ?? 0) - v)));
  return [r ?? 0, g ?? 0, b ?? 0];
}

describe('the themes of the base table', () => {
  it('give every theme the properties of the dark one and no other, so no role is left unset in one of them', () => {
    const dark = Object.keys(TABLES.dark).toSorted();
    expect(dark.length).toBeGreaterThan(100);
    for (const theme of THEMES) {
      expect(Object.keys(TABLES[theme]).toSorted(), theme).toEqual(dark);
    }
  });

  it('follow the system when the page names no theme: the light column under prefers-color-scheme', () => {
    expect(block(generalCss, ':root:not([data-theme])')).toEqual(TABLES.light);
  });
});

describe.each(THEMES)('the contrast of every pair the roles are used in, %s', (theme) => {
  /** A role of the table. */
  const role = (name: string): Colour => roleOf(theme, name);

  /** A role, which must be opaque, as its channels. */
  function solid(name: string): Rgb {
    const { rgb, alpha } = role(name);
    expect(alpha, `${name} is opaque`).toBe(1);
    return rgb;
  }

  const contexts = contextOf(theme);

  /** What stands on a surface, which must be opaque, as its channels: its own grey, a control's fill, a lift, its line. */
  function fill(surface: Surface, part: Part): Rgb {
    const { rgb, alpha } = contexts[surface][part];
    expect(alpha, `${surface} ${part} is opaque`).toBe(1);
    return rgb;
  }

  /** The lifted fills a pointer puts under text and icons. */
  const LIFTS: Part[] = ['control-hover', 'control-pressed', 'row-hover', 'row-pressed'];

  it('reads text-ink(1 to 3) on every surface at 4.5 : 1', () => {
    for (const step of [1, 2, 3]) {
      for (const surface of SURFACES) {
        expect(
          contrast(solid(`text-${String(step)}`), fill(surface, 'surface')),
          `text-ink(${String(step)}) on ${surface}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('reads icon-ink(1 to 3) on every surface at 3 : 1', () => {
    for (const step of [1, 2, 3]) {
      for (const surface of SURFACES) {
        expect(
          contrast(solid(`icon-${String(step)}`), fill(surface, 'surface')),
          `icon-ink(${String(step)}) on ${surface}`,
        ).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('reads text and icons on a control fill of every surface (the third text step only as disabled text on the nested one)', () => {
    for (const surface of SURFACES) {
      for (const step of [1, 2, 3]) {
        if (!(step === 3 && surface === 'nested')) {
          expect(
            contrast(solid(`text-${String(step)}`), fill(surface, 'control')),
            `text-ink(${String(step)}) on the control of ${surface}`,
          ).toBeGreaterThanOrEqual(4.5);
        }
        expect(
          contrast(solid(`icon-${String(step)}`), fill(surface, 'control')),
          `icon-ink(${String(step)}) on the control of ${surface}`,
        ).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('reads the first text and icon steps on every lift, the second text step on all but the nested surface', () => {
    for (const surface of SURFACES) {
      for (const part of LIFTS) {
        const under = fill(surface, part);
        expect(
          contrast(solid('text-1'), under),
          `text-ink(1) on ${surface} ${part}`,
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          contrast(solid('icon-1'), under),
          `icon-ink(1) on ${surface} ${part}`,
        ).toBeGreaterThanOrEqual(3);
        if (surface !== 'nested') {
          expect(
            contrast(solid('text-2'), under),
            `text-ink(2) on ${surface} ${part}`,
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });

  it('reads a toggle item at rest (the second icon step, the dimmest ink on them) on a track and a runner of every surface', () => {
    for (const surface of SURFACES) {
      for (const part of ['track', 'runner', 'runner-hover'] as const) {
        expect(
          contrast(solid('icon-2'), fill(surface, part)),
          `icon-ink(2) on ${surface} ${part}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('reads the first text and icon steps on a lit item under the pointer, on every surface', () => {
    for (const surface of SURFACES) {
      const under = fill(surface, 'lit-hover');
      expect(
        contrast(solid('text-1'), under),
        `text-ink(1) on ${surface} lit-hover`,
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrast(solid('icon-1'), under),
        `icon-ink(1) on ${surface} lit-hover`,
      ).toBeGreaterThanOrEqual(3);
    }
  });

  it('reads on-light() on accent() and on the orange tone at 4.5 : 1, and the accent ring on every surface at 3 : 1', () => {
    expect(contrast(solid('on-light'), solid('accent'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(solid('on-light'), solid('warning'))).toBeGreaterThanOrEqual(4.5);
    for (const surface of SURFACES) {
      expect(
        contrast(solid('accent'), fill(surface, 'surface')),
        `the focus ring on ${surface}`,
      ).toBeGreaterThanOrEqual(3);
    }
  });

  it('reads each signal tone on every surface at 3 : 1, and green as text at 4.5 : 1', () => {
    for (const name of ['danger', 'success', 'warning']) {
      for (const surface of SURFACES) {
        expect(
          contrast(solid(name), fill(surface, 'surface')),
          `${name} on ${surface}`,
        ).toBeGreaterThanOrEqual(3);
      }
    }
    for (const surface of SURFACES) {
      expect(
        contrast(solid('success'), fill(surface, 'surface')),
        `success text on ${surface}`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('reads text-ink(1) on each signal backing at 4.5 : 1', () => {
    for (const name of ['danger', 'success', 'warning']) {
      expect(contrast(solid('text-1'), solid(`${name}-backing`)), name).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('reads text-ink(1) at 4.5 : 1 and icon-ink(1) at 3 : 1 on the shade over any picture, the whitest and the blackest', () => {
    const shade = role('shade');
    for (const picture of [255, 0]) {
      const backing = over([picture, picture, picture], shade.rgb, shade.alpha);
      expect(
        contrast(solid('text-1'), backing),
        `text on the shade over ${String(picture)}`,
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrast(solid('icon-1'), backing),
        `icon on the shade over ${String(picture)}`,
      ).toBeGreaterThanOrEqual(3);
    }
  });

  it('keeps a state layer visible: the hover layer moves a surface by at least one step', () => {
    for (const surface of SURFACES) {
      const under = fill(surface, 'surface');
      const hovered = over(under, solid('text-1'), role('state-hover').alpha);
      expect(Math.abs(hovered[0] - under[0]), `hover on ${surface}`).toBeGreaterThanOrEqual(1);
    }
  });

  it('keeps a line visible: at least 4 lightness from its surface (on the side the theme lifts to), and where lines lift, softer than a control under the pointer (on the panel a line stands 2 bytes above a resting control)', () => {
    for (const surface of SURFACES) {
      const line = lightness(fill(surface, 'line'));
      const own = lightness(fill(surface, 'surface'));
      const side = line > own ? 1 : -1;
      expect(side * (line - own), `${surface}'s line from its surface`).toBeGreaterThanOrEqual(4);
      if (side > 0) {
        expect(line, `${surface}'s line under its control-hover`).toBeLessThan(
          lightness(fill(surface, 'control-hover')),
        );
      }
    }
  });
});
