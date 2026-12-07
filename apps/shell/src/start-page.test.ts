import { describe, expect, it } from 'vitest';

import { pageDataUrl } from './shell-page.ts';
import { setShellDark } from './shell-look.ts';
import { START_INTRO_HOLD_MS, START_WORDMARK_WIDTH, startPage } from './start-page.ts';
import { asRgb, level, splashWidth, textInk } from './testing/spa-tokens.ts';
import { WINDOW_BACKGROUND, WINDOW_BACKGROUND_LIGHT } from './window-controls.ts';

describe('the start page', () => {
  const { html, title } = startPage();

  it('is a complete document with no script, no link and no resource, under a CSP that allows only its inline style and inlined fonts', () => {
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain(
      `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:">`,
    );
    expect(html).not.toMatch(/<script|<link|<img|<image|<iframe|href=|src=|@import|javascript:/i);
    expect(title).toBe('Onart');
  });

  it('takes the SPA splash’s background for the page and for the window: the gallery surface', () => {
    expect(asRgb(WINDOW_BACKGROUND)).toBe(level(1));
    // pinned to the literal the ramp computes for the gallery, as the web manifest's test does
    expect(WINDOW_BACKGROUND).toBe('#0e0e0e');
    expect(html).toContain(`background:${WINDOW_BACKGROUND}`);
  });

  it('draws the wordmark as the SPA’s splash does: size(onart-splash) wide, in text-ink(1)', () => {
    expect(START_WORDMARK_WIDTH).toBe(splashWidth);
    expect(html).toContain(`.intro{display:block;width:${String(START_WORDMARK_WIDTH)}px`);
    expect(html).toContain(`color:${textInk(1)}`);
    expect(html).toContain(`color:${textInk(3)}`);
  });

  it('says nothing while the intro plays: its one line fades in only after it', () => {
    const delay = Number(/animation:line-in 400ms [^ ]+ (\d+)ms both/.exec(html)?.[1]);
    expect(delay).toBeGreaterThan(START_INTRO_HOLD_MS);
  });

  it('loads as a data: URL', () => {
    const url = pageDataUrl(startPage());
    expect(url.startsWith('data:text/html;charset=utf-8,')).toBe(true);
    expect(decodeURIComponent(url.slice(url.indexOf(',') + 1))).toBe(html);
    expect(url.length).toBeLessThan(1_000_000);
  });
});

describe('the start page and the window under the light theme', () => {
  it('take the light table’s gallery for the ground and its ink for the wordmark, as the dark ones take the dark table’s', () => {
    setShellDark(false);
    try {
      expect(asRgb(WINDOW_BACKGROUND_LIGHT)).toBe(level(1, 'light'));
      const { html } = startPage();
      expect(html).toContain(`background:${WINDOW_BACKGROUND_LIGHT}`);
      expect(html).toContain(`color:${textInk(1, 'light')}`);
      expect(html).toContain('color-scheme:light');
    } finally {
      setShellDark(true);
    }
  });
});
