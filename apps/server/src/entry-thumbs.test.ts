import { makeThumbIndex } from '@onart/core';
import { describe, expect, it } from 'vitest';

import { entryThumbPath, withEntryThumbs } from './entry-thumbs.ts';

import type { HubClient } from '@onart/core';

const BYTES = new Uint8Array([1, 2, 3]);
const thumb = (id: string) => (id === 'known' ? BYTES : undefined);

describe('entry thumbnails', () => {
  it('registers a model that ships a thumbnail in the picture index, and none that does not', () => {
    const thumbs = makeThumbIndex();
    const pathOf = entryThumbPath(thumb, thumbs);
    const path = pathOf('known');
    expect(path).toMatch(/^\/hub\/images\/[0-9a-f]{32}$/);
    expect(pathOf('known')).toBe(path);
    expect(thumbs.urlOf(path?.split('/').pop() ?? '')).toBe('entry:known');
    expect(pathOf('stranger')).toBeUndefined();
  });

  it('answers an entry picture from the shipped bytes and hands every other URL to the client', async () => {
    const asked: string[] = [];
    const inner = {
      image: (url: string) => {
        asked.push(url);
        return Promise.resolve(new Uint8Array([9]));
      },
    } as unknown as HubClient;
    const client = withEntryThumbs(inner, thumb);
    expect(await client.image('entry:known')).toBe(BYTES);
    await expect(client.image('entry:stranger')).rejects.toThrow(/No thumbnail/);
    expect(await client.image('https://huggingface.co/a/b/resolve/x/p.png')).toEqual(
      new Uint8Array([9]),
    );
    expect(asked).toEqual(['https://huggingface.co/a/b/resolve/x/p.png']);
  });

  it('serves an entry built from the templates index from the index, and a missing picture as a failure the page falls back from', async () => {
    const remote = {
      has: (id: string) => id === 'built' || id === 'bare',
      fetch: (id: string) => Promise.resolve(id === 'built' ? BYTES : undefined),
    };
    const thumbs = makeThumbIndex();
    expect(entryThumbPath(thumb, thumbs, remote)('built')).toMatch(/^\/hub\/images\//);
    expect(entryThumbPath(thumb, thumbs, remote)('stranger')).toBeUndefined();
    const client = withEntryThumbs({} as unknown as HubClient, thumb, remote);
    expect(await client.image('entry:built')).toBe(BYTES);
    await expect(client.image('entry:bare')).rejects.toThrow(/No thumbnail/);
  });
});
