import { afterEach, describe, expect, it, vi } from 'vitest';

import { isPhone, PHONE_QUERY } from './phone.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('isPhone', () => {
  it('follows matchMedia and is false without it', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === PHONE_QUERY }));
    expect(isPhone()).toBe(true);
    vi.stubGlobal('matchMedia', undefined);
    expect(isPhone()).toBe(false);
  });
});
