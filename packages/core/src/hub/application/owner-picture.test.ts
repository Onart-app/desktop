import { describe, expect, it } from 'vitest';

import { makeOwnerPictures } from './owner-picture.ts';
import { makeThumbIndex } from './thumb-index.ts';
import { makeFixedClock } from '../../system/testing/index.ts';
import { makeFakeOwnerClient, makeMemoryOwnerCache } from '../testing/index.ts';

const DAY = 24 * 60 * 60 * 1000;
const PHOTO = 'https://cdn-avatars.huggingface.co/v1/production/uploads/x/photo.png';
const GENERATED = 'https://huggingface.co/avatars/0f1e2d3c.svg';

/** A Hugging Face that knows `accounts` (`organization:Qwen` → its picture address), over a memory cache. */
const world = (accounts: Record<string, string>, max?: number) => {
  const client = makeFakeOwnerClient(accounts);
  const cache = makeMemoryOwnerCache();
  const clock = makeFixedClock('2026-11-08T10:00:00.000Z');
  const index = makeThumbIndex();
  const pictures = makeOwnerPictures({
    client,
    cache,
    index,
    clock,
    ...(max === undefined ? {} : { max }),
  });
  return {
    pictures,
    calls: client.calls,
    index,
    kept: cache.record,
    advance: (ms: number) => {
      clock.set(new Date(clock.now().getTime() + ms).toISOString());
    },
  };
};

describe("an owner's picture", () => {
  it('asks the organisation first and the user only when there is no such organisation', async () => {
    const w = world({ 'organization:Qwen': PHOTO, 'user:alice': `${PHOTO}?u` });

    const org = await w.pictures.ownerKey('Qwen');
    const user = await w.pictures.ownerKey('alice');

    expect(w.index.urlOf(org ?? '')).toBe(PHOTO);
    expect(w.index.urlOf(user ?? '')).toBe(`${PHOTO}?u`);
    expect(w.calls).toEqual(['organization:Qwen', 'organization:alice', 'user:alice']);
  });

  it('counts the generated picture, an http one and a foreign host as none, and asks again only after a week', async () => {
    const w = world({
      'user:plain': GENERATED,
      'user:insecure': PHOTO.replace('https', 'http'),
      'user:foreign': 'https://example.com/a.png',
    });

    for (const name of ['plain', 'insecure', 'foreign']) {
      expect(await w.pictures.ownerKey(name)).toBeNull();
    }
    const asked = w.calls.length;
    expect(await w.pictures.ownerKey('plain')).toBeNull();
    expect(w.calls).toHaveLength(asked);

    w.advance(8 * DAY);
    await w.pictures.ownerKey('plain');
    expect(w.calls.length).toBeGreaterThan(asked);
  });

  it('keeps at most the newest owners', async () => {
    const w = world({}, 3);

    for (const name of ['a', 'b', 'c', 'd', 'e']) {
      w.advance(1000);
      await w.pictures.ownerKey(name);
    }

    expect(Object.keys(w.kept()?.data ?? {}).sort()).toEqual(['c', 'd', 'e']);
  });
});
