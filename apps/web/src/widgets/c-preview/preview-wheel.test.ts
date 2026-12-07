import { describe, expect, it } from 'vitest';

import { wheelRoute } from './preview-wheel.ts';

/**
 * A span wrapped in one div per selector, innermost first: a class name, or `[name=value]` for an attribute.
 * Returns the span.
 */
function inside(...ancestors: string[]): Element {
  const span = document.createElement('span');
  let child: Element = span;
  for (const selector of ancestors) {
    const parent = document.createElement('div');
    if (selector.startsWith('[')) {
      const [name, value] = selector.slice(1, -1).split('=');
      parent.setAttribute(name ?? '', (value ?? '').replaceAll('"', ''));
    } else {
      parent.setAttribute('class', selector);
    }
    parent.append(child);
    child = parent;
  }
  return span;
}

describe('wheelRoute', () => {
  it('sends a wheel over the desktop stage to the stage', () => {
    const target = inside('c-image-stage__view', '[data-zoom-stage]');
    expect(wheelRoute(target, false)).toBe('stage');
    expect(wheelRoute(target, true)).toBe('stage');
  });

  it('leaves the info panel, the phone sheet and a menu their own scroll, but never with Ctrl', () => {
    for (const own of [
      'c-preview-side__scroll',
      'c-preview-phone__body',
      'c-ref-circles_square',
      '[role="menu"]',
    ]) {
      const target = inside(own);
      expect(wheelRoute(target, false), own).toBe('leave');
      expect(wheelRoute(target, true), own).toBe('block');
    }
  });

  it('blocks everything else: the backdrop, the head, the bar, and the page behind', () => {
    for (const other of ['c-preview__backdrop', 'c-preview-side__head', 'c-preview-actions']) {
      expect(wheelRoute(inside(other), false), other).toBe('block');
    }
    expect(wheelRoute(document.body, false)).toBe('block');
    expect(wheelRoute(null, false)).toBe('block');
    expect(wheelRoute(window, true)).toBe('block');
  });

  it("sends a wheel over the phone form's stage to it too: its zoom is the desktop's", () => {
    const target = inside('c-preview-phone__stage');
    expect(wheelRoute(target, false)).toBe('stage');
    expect(wheelRoute(target, true)).toBe('stage');
  });

  it('leaves the settings window alone', () => {
    expect(wheelRoute(inside('[data-settings-modal=""]'), false)).toBe('leave');
    expect(wheelRoute(inside('[data-settings-modal=""]'), true)).toBe('leave');
  });
});
