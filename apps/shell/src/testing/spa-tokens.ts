/**
 * The SPA's design tokens as the shell's tests read them: the base table of `apps/web/src/app/styles/variables.sass` (the dark column
 * first, the light column after it), computed the way `functions.sass` computes a role (`level(n)`, `line(n)`, `text-ink(n)`,
 * `accent()`, `state(name)`), so a page of the shell can be held to the table of either theme. Only test files import this file.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const SASS = readFileSync(
  join(import.meta.dirname, '..', '..', '..', 'web', 'src', 'app', 'styles', 'variables.sass'),
  'utf8',
);

/** The themes of the table. */
export type Theme = 'dark' | 'light';

/** Where the light column starts; the dark one is everything above it. */
const LIGHT_AT = SASS.indexOf('// ---- the light column');
const SOURCE: Record<Theme, string> = {
  dark: SASS.slice(0, LIGHT_AT),
  light: SASS.slice(LIGHT_AT),
};

/** The groups of the first match of `pattern` in a theme's column. */
const found = (theme: Theme, pattern: string): readonly string[] => {
  const match = new RegExp(pattern, 'm').exec(SOURCE[theme]);
  if (match === null) throw new Error(`${pattern} is not in the ${theme} column of variables.sass`);
  return match.slice(1).map((group) => group);
};

/** The number of the first group of `pattern` in a theme's column. */
const number = (theme: Theme, pattern: string): number => Number(found(theme, pattern)[0]);

/** A grey byte as the colour a page writes. */
const grey = (byte: number): string => `rgb(${String(byte)} ${String(byte)} ${String(byte)})`;

/** The OKLCH lightness (%) of a grey byte: an untinted grey has no chroma, so its lightness is the cube root of its linear light. */
const byteLightness = (byte: number): number => {
  const c = byte / 255;
  const linear = c <= 0.040_45 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  return 100 * linear ** (1 / 3);
};

/** A grey of OKLCH lightness `percent` as a byte. */
const greyByte = (percent: number): number => {
  const linear = (percent / 100) ** 3;
  const encoded = linear <= 0.003_130_8 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - 0.055;
  return Math.round(255 * encoded);
};

/** The ramp steps the old level numbers name: the gallery, the panel, what is raised and what is nested. */
const LEVEL_STEPS = [1, 2, 4, 5] as const;

/** The ramp of a theme's grey bytes (`greys: ...`). */
const ramp = (theme: Theme): readonly number[] =>
  (found(theme, String.raw`\bgreys: ([\d ]+)[,)]`)[0] ?? '').trim().split(/\s+/).map(Number);

/** The byte of the surface of level n (1 to 4). */
const levelByte = (theme: Theme, n: number): number => {
  const step = LEVEL_STEPS[n - 1];
  const byte = step === undefined ? undefined : ramp(theme)[step - 1];
  if (byte === undefined) throw new Error(`level(${String(n)}): the levels are 1 to 4`);
  return byte;
};

/** `level(n)` (1 to 4): the surface of that level, as a colour. */
export const level = (n: number, theme: Theme = 'dark'): string => grey(levelByte(theme, n));

/** `line(n)`: the line on the surface of level n, the surface lifted by the table's line lift (below zero in light: it darkens). */
export const line = (n: number, theme: Theme = 'dark'): string =>
  grey(
    greyByte(
      byteLightness(levelByte(theme, n)) +
        number(theme, String.raw`(?:\$lifts: |\(lifts: )\(line: (-?[\d.]+)`),
    ),
  );

/** `text-ink(n)`: the text step n, as a grey byte (the ink starts at `start` and moves `2 * step` a text step). */
const inkByte = (theme: Theme, n: number): number => {
  const [start = '0', step = '0'] = found(
    theme,
    String.raw`(?:\$ink: |\(ink: )\(start: (-?\d+), step: (-?\d+)`,
  );
  return Number(start) - 2 * (n - 1) * Number(step);
};

/** `text-ink(n)` as a colour. */
export const textInk = (n: number, theme: Theme = 'dark'): string => grey(inkByte(theme, n));

/** `accent()`: the primary button's grey (white in dark, near-black in light). */
export const accentOf = (theme: Theme): string =>
  grey(
    number(
      theme,
      theme === 'dark' ? String.raw`^\$accent-grey: (\d+)` : String.raw`\(accent: (\d+),`,
    ),
  );

/** The step of the ramp that text and icons take on the accent (`on-accent`). */
const onLightByte = (theme: Theme): number => {
  const step = number(
    theme,
    theme === 'dark' ? String.raw`^\$on-accent: (\d+)` : String.raw`\bon-accent: (\d+)`,
  );
  const byte = ramp(theme)[step - 1];
  if (byte === undefined) throw new Error(`on-accent step ${String(step)} is not in the ramp`);
  return byte;
};

/** `on-light()`: the text and icons on the accent, as a colour. */
export const onLight = (theme: Theme = 'dark'): string => grey(onLightByte(theme));

/**
 * `state(name)` (the content colour at the state's alpha) or, with `onLightFill`, `state-dark(name)` (`on-light()` at that alpha),
 * written as a page writes it: `rgb(240 240 240 / .06)`.
 */
export const state = (
  name: 'hover' | 'pressed' | 'drag',
  onLightFill = false,
  theme: Theme = 'dark',
): string => {
  const alpha = number(theme, String.raw`\bstates: \(.*?\b${name}: (\.\d+)`);
  const byte = onLightFill ? onLightByte(theme) : inkByte(theme, 1);
  return `rgb(${String(byte)} ${String(byte)} ${String(byte)} / ${String(alpha).replace(/^0/, '')})`;
};

/** The width of the wordmark on the SPA's start splash, px (`size(onart-splash)`). */
export const splashWidth: number = (() => {
  const match = /\bonart-splash: (\d+)px/m.exec(SASS);
  if (match?.[1] === undefined) throw new Error('no onart-splash in variables.sass');
  return Number(match[1]);
})();

/** A colour in a page as `rgb(...)` text, whether it was written as `#rrggbb` or already as `rgb(...)`. */
export const asRgb = (colour: string): string => {
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(colour);
  if (hex === null) return colour;
  const [r, g, b] = [hex[1], hex[2], hex[3]].map((part) =>
    String(Number.parseInt(part ?? '0', 16)),
  );
  return `rgb(${r ?? '0'} ${g ?? '0'} ${b ?? '0'})`;
};

/** `$font-sans` as the table writes it. */
export const fontSans: string = (() => {
  const match = /^\$font-sans: (.+)$/m.exec(SASS);
  if (match?.[1] === undefined) throw new Error('no $font-sans in variables.sass');
  return match[1].replaceAll(/\s*,\s*/g, ',');
})();

/** `$tracking`: the letter-spacing of the studio's text. */
export const tracking: string = (() => {
  const match = /^\$tracking: (\S+)/m.exec(SASS);
  if (match?.[1] === undefined) throw new Error('no $tracking in variables.sass');
  return match[1];
})();
