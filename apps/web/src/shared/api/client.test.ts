import { afterEach, describe, expect, it, vi } from 'vitest';

import { showSide } from '../lib/index.ts';
import { createStudioClient } from './client.ts';

afterEach(() => {
  vi.unstubAllGlobals();
  showSide('normal');
});

describe('createStudioClient', () => {
  /** Makes one call through a client built with `options` and answers the init the page's `fetch` was given. */
  async function initOfOneCall(options?: {
    keepalive?: boolean;
  }): Promise<RequestInit | undefined> {
    let seen: RequestInit | undefined;
    vi.stubGlobal('fetch', (_request: Request, init?: RequestInit) => {
      seen = init;
      return Promise.resolve(new Response(JSON.stringify({ json: null }), { status: 200 }));
    });
    await createStudioClient('http://studio.test', options).system.health();
    return seen;
  }

  it('sends its requests so that they outlive the page only when asked to', async () => {
    expect((await initOfOneCall({ keepalive: true }))?.keepalive).toBe(true);
    expect((await initOfOneCall())?.keepalive).toBeUndefined();
  });

  it('tells the studio on every call which side the window shows, the side at the time of the call', async () => {
    const sides: (string | null)[] = [];
    vi.stubGlobal('fetch', (request: Request) => {
      sides.push(request.headers.get('x-onart-side'));
      return Promise.resolve(new Response(JSON.stringify({ json: null }), { status: 200 }));
    });
    const client = createStudioClient('http://studio.test');
    await client.system.health();
    showSide('session');
    await client.system.health();
    showSide('normal');
    await client.system.health();
    expect(sides).toEqual(['normal', 'session', 'normal']);
  });
});
