import { describe, expect, it } from 'vitest';

import { eraseLlamaSlots } from './llama-slots.ts';

describe('eraseLlamaSlots', () => {
  it('posts the erase of the one slot to the server on its port, and says whether it took', async () => {
    const seen: { url: string; method: string | undefined }[] = [];
    const answering =
      (status: number): typeof fetch =>
      (input, init) => {
        seen.push({ url: input as string, method: init?.method });
        return Promise.resolve(new Response('{}', { status }));
      };

    expect(await eraseLlamaSlots('http://127.0.0.1:9250', { fetch: answering(200) })).toBe(true);
    expect(await eraseLlamaSlots('http://127.0.0.1:9250', { fetch: answering(501) })).toBe(false);
    expect(seen[0]).toEqual({ url: 'http://127.0.0.1:9250/slots/0?action=erase', method: 'POST' });
  });

  it('never throws: a server that is gone is an erase that did not happen', async () => {
    const refusing: typeof fetch = () => Promise.reject(new Error('ECONNREFUSED'));

    expect(await eraseLlamaSlots('http://127.0.0.1:9250', { fetch: refusing })).toBe(false);
  });
});
