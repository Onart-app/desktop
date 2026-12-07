/**
 * The studio's look as the shell's own pages draw it: the SPA's design tokens (`apps/web/src/app/styles/variables.sass` through
 * `functions.sass`) written out as the colours a `data:` page can use, since a page of the shell has no stylesheet to share. The
 * ground, the ink steps and the accent are computed from the table's base numbers; a test reads the table and compares, so a
 * changed theme fails there. Every page of the shell takes its colours from here, never its own.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { WINDOW_BACKGROUND, WINDOW_BACKGROUND_LIGHT } from './window-controls.ts';

/** The colours of one theme's column of the table, as a page of the shell writes them. */
export interface ShellColours {
  /** `level(1)`: the window's ground. */
  readonly level1: string;
  /** `line(1)`: the hairline on the ground. */
  readonly line1: string;
  /** `text-ink(1)`: content and what is under the pointer. */
  readonly ink1: string;
  /** `text-ink(2)`: labels and the second choice. */
  readonly ink2: string;
  /** `text-ink(3)`: placeholders, units, meta. */
  readonly ink3: string;
  /** `accent()`: the primary button, the focus ring. */
  readonly accent: string;
  /** `on-light()`: the text on the accent's fill. */
  readonly onAccent: string;
  /** `state(hover)`: the layer a pointer paints over a surface. */
  readonly hover: string;
  /** `state-dark(hover)`: the same layer over the accent's fill. */
  readonly hoverOnAccent: string;
}

/** The dark column. */
const DARK_COLOURS: ShellColours = {
  level1: WINDOW_BACKGROUND,
  line1: 'rgb(32 32 32)',
  ink1: 'rgb(240 240 240)',
  ink2: 'rgb(208 208 208)',
  ink3: 'rgb(176 176 176)',
  accent: 'rgb(255 255 255)',
  onAccent: WINDOW_BACKGROUND,
  hover: 'rgb(240 240 240 / .06)',
  hoverOnAccent: 'rgb(14 14 14 / .06)',
};

/** The light column. */
const LIGHT_COLOURS: ShellColours = {
  level1: WINDOW_BACKGROUND_LIGHT,
  line1: 'rgb(187 187 187)',
  ink1: 'rgb(20 20 20)',
  ink2: 'rgb(52 52 52)',
  ink3: 'rgb(84 84 84)',
  accent: 'rgb(20 20 20)',
  onAccent: 'rgb(255 255 255)',
  hover: 'rgb(20 20 20 / .06)',
  hoverOnAccent: 'rgb(255 255 255 / .06)',
};

let dark = true;

/** Tells the shell's pages which theme to draw in: the look's, set when the look is read and at every change of it (a page is drawn when it is shown). */
export const setShellDark = (value: boolean): void => {
  dark = value;
};

/** The colours the shell's pages draw in now, the look's theme. */
export const shellColours = (): ShellColours => (dark ? DARK_COLOURS : LIGHT_COLOURS);

/** The `color-scheme` of the page now, so the browser's own controls and canvas follow the theme. */
export const shellScheme = (): 'dark' | 'light' => (dark ? 'dark' : 'light');

/** `$font-sans`: the studio's text face, Inter first, then the system's. */
export const FONT_SANS =
  "'Inter Variable','Inter',ui-sans-serif,system-ui,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif";

/** `$tracking`: the letter-spacing of every text of the studio. */
export const TRACKING = '.003em';

/** The studio's heading (16 px, weight 600) sits on this line height. */
export const HEADING_LINE = '32px';

/** The two subsets of the studio's Inter (`apps/web/src/app/styles/fonts.sass`) and the ranges each one covers. */
export const FONT_SUBSETS = [
  {
    file: 'inter-cyrillic-wght-normal.woff2',
    range: 'U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116',
  },
  {
    file: 'inter-latin-wght-normal.woff2',
    range:
      'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD',
  },
] as const;

/**
 * Where the font files are: `fonts` beside the bundle (the build copies them there), else the SPA's own folder when the shell runs
 * from source.
 */
const fontFolders = (): readonly string[] => [
  join(import.meta.dirname, 'fonts'),
  join(import.meta.dirname, '..', '..', 'web', 'src', 'app', 'styles', 'fonts'),
];

let fontFaces: string | undefined;

/**
 * The `@font-face` rules of the studio's Inter with the files inlined as `data:` URLs, so a page needs no network and no file
 * access; read once per process. A folder without the files gives no rules and the page falls back to the system face (a test
 * holds the source folder to have them).
 */
export const interFontFaces = (): string => {
  fontFaces ??= (() => {
    const folder = fontFolders().find((dir) =>
      FONT_SUBSETS.every((subset) => existsSync(join(dir, subset.file))),
    );
    if (folder === undefined) return '';
    try {
      return FONT_SUBSETS.map(
        ({ file, range }) =>
          `@font-face{font-family:'Inter Variable';font-style:normal;font-weight:100 900;` +
          `src:url(data:font/woff2;base64,${readFileSync(join(folder, file)).toString('base64')}) format('woff2');unicode-range:${range}}`,
      ).join('\n');
    } catch {
      // A file that cannot be read costs only the face: the page still shows, in the system's font.
      return '';
    }
  })();
  return fontFaces;
};
