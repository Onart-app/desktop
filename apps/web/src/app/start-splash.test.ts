import { describe, expect, it } from 'vitest';

import {
  START_SPLASH_KEY,
  endStartHandoff,
  startSplashDue,
  startSplashWanted,
  withoutIntroParam,
} from './start-splash.ts';

/** A `Storage` kept in a map. */
function memory(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => {
      map.clear();
    },
    getItem: (key) => map.get(key) ?? null,
    key: (index) => [...map.keys()][index] ?? null,
    removeItem: (key) => {
      map.delete(key);
    },
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
}

describe('startSplashWanted', () => {
  it('is false in an agent instance build unless the URL has ?splash=1, and leaves the flag alone', () => {
    const store = memory();
    expect(startSplashWanted(true, '', () => store)).toBe(false);
    expect(startSplashWanted(true, '?splash=0', () => store)).toBe(false);
    expect(store.getItem(START_SPLASH_KEY)).toBeNull();
  });

  it('plays in an agent instance build that opts in with ?splash=1, once per window', () => {
    const store = memory();
    expect(startSplashWanted(true, '?a=1&splash=1', () => store)).toBe(true);
    expect(startSplashWanted(true, '?splash=1', () => store)).toBe(false);
  });

  it('is startSplashDue everywhere else', () => {
    const store = memory();
    expect(startSplashWanted(false, '', () => store)).toBe(true);
    expect(startSplashWanted(false, '', () => store)).toBe(false);
  });
});

describe('startSplashWanted after the shell’s start page (intro=played)', () => {
  it('is the still splash on the first load of a window, and leaves the flag for the splash to set', () => {
    const store = memory();
    expect(startSplashWanted(false, '?intro=played', () => store)).toBe('still');
    expect(store.getItem(START_SPLASH_KEY)).toBeNull();
  });

  it('is no splash when the window already has its flag, and drops the parameter at once', () => {
    const store = memory();
    store.setItem(START_SPLASH_KEY, '1');
    window.history.replaceState(null, '', '/app/?intro=played#/p/x');
    expect(startSplashWanted(false, '?intro=played', () => store)).toBe(false);
    expect(window.location.search).toBe('');
    expect(window.location.hash).toBe('#/p/x');
    window.history.replaceState(null, '', '/');
  });

  it('is still the still splash when the storage cannot be read', () => {
    const blocked = (): Storage => {
      throw new Error('blocked');
    };
    expect(startSplashWanted(false, '?intro=played', blocked)).toBe('still');
  });

  it('ignores any other value of the parameter', () => {
    const store = memory();
    expect(startSplashWanted(false, '?intro=other', () => store)).toBe(true);
  });

  it('stays off in an agent instance build without ?splash=1, whatever the parameter says', () => {
    expect(startSplashWanted(true, '?intro=played', () => memory())).toBe(false);
  });
});

describe('withoutIntroParam', () => {
  it('drops only the intro parameter and keeps the path, the others and the hash', () => {
    expect(withoutIntroParam('http://127.0.0.1:9240/app/?intro=played#/p/x?a=1')).toBe(
      '/app/#/p/x?a=1',
    );
    expect(withoutIntroParam('http://127.0.0.1:9240/app/?a=1&intro=played&b=2#/')).toBe(
      '/app/?a=1&b=2#/',
    );
    expect(withoutIntroParam('http://127.0.0.1:9240/app/#/x')).toBe('/app/#/x');
  });
});

describe('endStartHandoff', () => {
  it('sets the flag and replaces the address without the parameter, keeping the history state', () => {
    const store = memory();
    const replaced: unknown[][] = [];
    endStartHandoff(() => store, {
      location: { href: 'http://127.0.0.1:9240/app/?intro=played#/p/x' },
      history: {
        state: { position: 3 },
        replaceState: (...args: unknown[]) => {
          replaced.push(args);
        },
      },
    } as unknown as Pick<Window, 'location' | 'history'>);
    expect(store.getItem(START_SPLASH_KEY)).toBe('1');
    expect(replaced).toEqual([[{ position: 3 }, '', '/app/#/p/x']]);
  });

  it('does not throw when the storage or the history refuses, and a refusal costs only its own part', () => {
    const href = 'http://127.0.0.1:9240/app/?intro=played';
    const replaced: unknown[][] = [];
    // a blocked store: the address is still cleaned
    endStartHandoff(
      () => {
        throw new Error('blocked');
      },
      {
        location: { href },
        history: {
          state: null,
          replaceState: (...args: unknown[]) => {
            replaced.push(args);
          },
        },
      } as unknown as Pick<Window, 'location' | 'history'>,
    );
    expect(replaced).toEqual([[null, '', '/app/']]);
    // a refused `replaceState`: the flag is still set
    const store = memory();
    endStartHandoff(() => store, {
      location: { href },
      history: {
        state: null,
        replaceState: () => {
          throw new Error('refused');
        },
      },
    } as unknown as Pick<Window, 'location' | 'history'>);
    expect(store.getItem(START_SPLASH_KEY)).toBe('1');
  });
});

describe('startSplashDue', () => {
  it('is true on the first load of a window and false on every reload after it', () => {
    const store = memory();
    expect(startSplashDue(() => store)).toBe(true);
    expect(store.getItem(START_SPLASH_KEY)).toBe('1');
    expect(startSplashDue(() => store)).toBe(false);
    expect(startSplashDue(() => store)).toBe(false);
  });

  it('is true again in another window (its own session storage)', () => {
    expect(startSplashDue(() => memory())).toBe(true);
    expect(startSplashDue(() => memory())).toBe(true);
  });

  it('is false when the storage cannot be used, so a blocked store never replays the intro', () => {
    expect(
      startSplashDue(() => {
        throw new Error('blocked');
      }),
    ).toBe(false);
    const readOnly = memory();
    readOnly.setItem = () => {
      throw new Error('quota');
    };
    expect(startSplashDue(() => readOnly)).toBe(false);
  });

  it("uses the page's sessionStorage by default", () => {
    sessionStorage.removeItem(START_SPLASH_KEY);
    expect(startSplashDue()).toBe(true);
    expect(startSplashDue()).toBe(false);
    sessionStorage.removeItem(START_SPLASH_KEY);
  });
});
