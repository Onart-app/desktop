import { afterEach, describe, expect, it, vi } from 'vitest';

// the setup file itself: the test proves what it installs, so it takes the file as its subject
import './no-fetch.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the setup file of the SPA tests', () => {
  it('makes an unstubbed fetch fail with the address, and a test’s own stub works over it and gives it back', async () => {
    expect(() => fetch('/rpc/frames/list')).toThrow('/rpc/frames/list');
    expect(() => fetch(new URL('http://studio.test/a'))).toThrow('http://studio.test/a');
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('mine')));
    expect(await (await fetch('/x')).text()).toBe('mine');
    vi.unstubAllGlobals();
    expect(() => fetch('/y')).toThrow('/y');
  });
});
