import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { FONT_SUBSETS, setShellDark } from './shell-look.ts';
import { actionOf, actionUrl, escapeHtml, shellPage } from './shell-page.ts';
import {
  accentOf,
  asRgb,
  fontSans,
  level,
  line,
  onLight,
  state,
  textInk,
  tracking,
} from './testing/spa-tokens.ts';

const STYLES = join(import.meta.dirname, '..', '..', 'web', 'src', 'app', 'styles');

describe('escapeHtml', () => {
  it('escapes the five characters that can open a tag or an attribute', () => {
    expect(escapeHtml(`<img src=x onerror="a('b')">&`)).toBe(
      '&lt;img src=x onerror=&quot;a(&#39;b&#39;)&quot;&gt;&amp;',
    );
  });
});

describe('the buttons of a page', () => {
  it('are links one scheme long that the window can read back', () => {
    for (const action of [
      'retry',
      'log',
      'quit',
      'restart-backend',
      'default-folder',
      'yes',
      'no',
    ] as const) {
      expect(actionOf(actionUrl(action))).toBe(action);
    }
    expect(actionOf('onart-action:format-disk')).toBeUndefined();
    expect(actionOf('http://127.0.0.1:9240/')).toBeUndefined();
  });

  it('come in the order given, the first one the main one, with the label escaped', () => {
    const { html } = shellPage({
      heading: 'h',
      paragraphs: [],
      buttons: [
        { action: 'no', label: 'Cancel <b>' },
        { action: 'yes', label: 'Yes' },
      ],
    });
    expect(html.indexOf(actionUrl('no'))).toBeLessThan(html.indexOf(actionUrl('yes')));
    expect(html).toContain('<a class="main"');
    expect(html).toContain('Cancel &lt;b&gt;');
  });
});

describe('the look of a page', () => {
  const sample = () =>
    shellPage({
      heading: 'h',
      paragraphs: ['p'],
      log: { intro: 'i', text: 'a log line' },
      buttons: [
        { action: 'retry', label: 'a' },
        { action: 'quit', label: 'b' },
      ],
    });
  const { html } = sample();
  const whole = html.slice(html.indexOf('<style>'), html.indexOf('</style>'));
  const style = whole.replace(/@font-face\{[^}]*\}/g, '');

  it.each(['dark', 'light'] as const)(
    'draws only in the SPA’s %s colours: the ground, the ink steps, a hairline, the accent and the hover layers',
    (theme) => {
      setShellDark(theme === 'dark');
      try {
        const page = sample().html;
        const css = page.slice(page.indexOf('<style>'), page.indexOf('</style>'));
        const allowed = new Set([
          level(1, theme),
          line(1, theme),
          textInk(1, theme),
          textInk(2, theme),
          accentOf(theme),
          onLight(theme),
          state('hover', false, theme),
          state('hover', true, theme),
        ]);
        const colours = [
          ...css.replace(/@font-face\{[^}]*\}/g, '').matchAll(/#[0-9a-f]{6}\b|rgb\([^)]*\)/gi),
        ].map((found) => asRgb(found[0]));
        expect(colours.length).toBeGreaterThan(0);
        expect(colours.filter((colour) => !allowed.has(colour))).toEqual([]);
        expect(colours).toContain(level(1, theme));
        expect(css).toContain(`color-scheme:${theme}`);
      } finally {
        setShellDark(true);
      }
    },
  );

  it('sets text in the studio’s Inter, embedded as data (the files exist, the CSS names them, the CSP allows only data)', () => {
    for (const { file, range } of FONT_SUBSETS) {
      expect(existsSync(join(STYLES, 'fonts', file))).toBe(true);
      // the SPA's own rule for the same file covers the same range
      const sass = readFileSync(join(STYLES, 'fonts.sass'), 'utf8');
      expect(sass).toContain(file);
      expect(sass).toContain(range);
    }
    expect(
      whole.match(/@font-face\{[^}]*src:url\(data:font\/woff2;base64,[A-Za-z0-9+/=]{1000,}\)/g),
    ).toHaveLength(FONT_SUBSETS.length);
    expect(whole).not.toMatch(/url\((?!data:)/);
    expect(html).toContain('font-src data:');
    expect(style).toContain(`font:400 14px/20px ${fontSans}`);
    expect(style).toContain(`letter-spacing:${tracking}`);
  });
});
