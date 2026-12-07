import { describe, expect, it } from 'vitest';

import { isCut } from './is-cut.ts';

/** happy-dom has no layout: the two measures are given by hand. */
function sized(scrollWidth: number, clientWidth: number): HTMLElement {
  const el = document.createElement('span');
  Object.defineProperty(el, 'scrollWidth', { value: scrollWidth });
  Object.defineProperty(el, 'clientWidth', { value: clientWidth });
  return el;
}

describe('isCut', () => {
  it('is true only when the text is wider than its place', () => {
    expect(isCut(sized(120, 100))).toBe(true);
    expect(isCut(sized(100, 100))).toBe(false);
    expect(isCut(sized(80, 100))).toBe(false);
  });

  it('treats an element that is not there as not cut', () => {
    expect(isCut(null)).toBe(false);
    expect(isCut(undefined)).toBe(false);
  });
});
