import { effectScope } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { matchesNow, useMediaQuery } from './media.ts';

/** A `matchMedia` whose single list can be flipped by the test. */
const stubMatchMedia = (initial: boolean) => {
  const listeners = new Set<(event: { matches: boolean }) => void>();
  const list = {
    matches: initial,
    addEventListener: (_type: string, listener: (event: { matches: boolean }) => void) =>
      listeners.add(listener),
    removeEventListener: (_type: string, listener: (event: { matches: boolean }) => void) =>
      listeners.delete(listener),
  };
  vi.stubGlobal('matchMedia', () => list);
  return {
    listeners,
    flip: (matches: boolean) => {
      list.matches = matches;
      for (const listener of listeners) {
        listener({ matches });
      }
    },
  };
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('media queries', () => {
  it('reads the query now', () => {
    stubMatchMedia(true);
    expect(matchesNow('(max-width: 1px)')).toBe(true);
  });

  it('follows the query and stops with its scope', () => {
    const media = stubMatchMedia(false);
    const scope = effectScope();
    const narrow = scope.run(() => useMediaQuery('(max-width: 1px)'));

    expect(narrow?.value).toBe(false);
    media.flip(true);
    expect(narrow?.value).toBe(true);

    scope.stop();
    expect(media.listeners.size).toBe(0);
  });

  it('stays false where matchMedia is missing', () => {
    vi.stubGlobal('matchMedia', undefined);
    expect(useMediaQuery('(max-width: 1px)').value).toBe(false);
  });
});
