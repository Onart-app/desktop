import { describe, expect, it } from 'vitest';

import { imagePath, makeThumbIndex } from './thumb-index.ts';
import { must, settle } from '../../testing/index.ts';
import { hubError, makeProbeHub, pictureBytes } from '../testing/index.ts';

const URL_A = 'https://huggingface.co/a/b/resolve/' + 'c'.repeat(40) + '/images/a.png';

const withPicture = (url = URL_A, bytes = pictureBytes('png', 1, 2, 3)) => {
  const w = makeProbeHub();
  w.client.content.images[url] = bytes;
  return { w, key: w.index.register(url) };
};

const marker = (bytes: Uint8Array | null | undefined): string =>
  String.fromCharCode(...(bytes?.subarray(0, 4) ?? []));

describe('the picture index', () => {
  it('gives the same 32-hex key for the same URL, remembers the URL and names its path', () => {
    const index = makeThumbIndex();

    const key = index.register(URL_A);

    expect(key).toMatch(/^[0-9a-f]{32}$/);
    expect(index.register(URL_A)).toBe(key);
    expect(index.register(`${URL_A}2`)).not.toBe(key);
    expect(index.urlOf(key)).toBe(URL_A);
    expect(index.urlOf('0'.repeat(32))).toBeUndefined();
    expect(imagePath(key)).toBe(`/hub/images/${key}`);
  });

  it('holds of a list the pictures its last build kept, and nothing of a card or another list', () => {
    const index = makeThumbIndex();
    const old = index.register(URL_A, 'list');
    const kept = index.register(`${URL_A}2`, 'list');
    const other = index.register(`${URL_A}3`, 'other');
    const card = index.register(`${URL_A}4`);

    index.keep('list', [kept]);

    expect([old, kept, other, card].map((key) => index.urlOf(key) !== undefined)).toEqual([
      false,
      true,
      true,
      true,
    ]);
  });
});

describe('the original', () => {
  it('fetches a registered picture once, keeps it by its sniffed type and serves it from disk after', async () => {
    const { w, key } = withPicture();

    const first = must((await w.image.original(key)) ?? undefined);
    const second = must((await w.image.original(key)) ?? undefined);

    expect(first.type).toBe('png');
    expect(Array.from(first.bytes.subarray(-3))).toEqual([1, 2, 3]);
    expect(second.bytes).toEqual(first.bytes);
    expect(w.client.calls).toEqual([`image:${URL_A}`]);
    expect([...w.images.files.keys()]).toEqual([`originals/${key}.png`]);
    expect(w.images.touched).toEqual([key]);
  });

  it('answers null for a key nobody registered, without any request', async () => {
    const { w } = withPicture();

    expect(await w.image.original('f'.repeat(32))).toBeNull();
    expect(await w.image.preview('f'.repeat(32), 256)).toBeNull();
    expect(w.client.calls).toEqual([]);
  });

  it('serves a kept original even when the index forgot the key', async () => {
    const { w, key } = withPicture();
    await w.image.original(key);
    const fresh = makeProbeHub();
    fresh.images.files.set(`originals/${key}.jpeg`, pictureBytes('jpeg', 9));

    expect((await fresh.image.original(key))?.type).toBe('jpeg');
    expect(Array.from((await fresh.image.preview(key, 768))?.subarray(4) ?? [])).toEqual(
      Array.from(pictureBytes('jpeg', 9)),
    );
    expect(fresh.client.calls).toEqual([]);
  });

  it('keeps bytes that are no picture but never serves them, and does not fetch them again', async () => {
    const { w, key } = withPicture(URL_A, Uint8Array.from([1, 2, 3, 4]));

    expect(await w.image.original(key)).toBeNull();
    expect(await w.image.preview(key, 256)).toBeNull();
    expect(await w.image.original(key)).toBeNull();

    expect(w.client.calls).toEqual([`image:${URL_A}`]);
    expect(w.resizer.requests).toEqual([]);
    expect([...w.images.files.keys()]).toEqual([`originals/${key}.bin`]);
  });

  it('shares one fetch between calls for one key', async () => {
    const { w, key } = withPicture();
    const release = w.client.hold('image');

    const calls = Promise.all([
      w.image.original(key),
      w.image.original(key),
      w.image.preview(key, 256),
      w.image.preview(key, 768),
    ]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    release();
    await calls;

    expect(w.client.calls).toEqual([`image:${URL_A}`]);
  });

  it('keeps nothing when the picture cannot be had, and lets a later call retry', async () => {
    const { w, key } = withPicture();
    w.client.fail(hubError('too-large'));

    await expect(w.image.original(key)).rejects.toMatchObject({ details: { reason: 'too-large' } });
    await expect(w.image.preview(key, 256)).rejects.toMatchObject({
      details: { reason: 'too-large' },
    });
    expect(w.images.files.size).toBe(0);

    w.client.fail(undefined);
    expect(await w.image.original(key)).not.toBeNull();
  });
});

describe('the previews', () => {
  it('encodes each frame preview size from one fetched original and serves the finished file after', async () => {
    const { w, key } = withPicture();

    const small = await w.image.preview(key, 256);
    const medium = await w.image.preview(key, 768);
    const large = await w.image.preview(key, 1600);
    const again = await w.image.preview(key, 256);

    expect([small, medium, large].map(marker)).toEqual(['WEBP', 'WEBP', 'WEBP']);
    expect(again).toEqual(small);
    expect(w.client.calls).toEqual([`image:${URL_A}`]);
    expect(w.resizer.requests).toEqual(
      [256, 768, 1600].map((size) => ({
        source: `originals/${key}.png`,
        target: `previews/${key}_${String(size)}.webp`,
        longSide: size,
      })),
    );
    expect([...w.images.files.keys()].sort()).toEqual(
      [
        `originals/${key}.png`,
        `previews/${key}_256.webp`,
        `previews/${key}_768.webp`,
        `previews/${key}_1600.webp`,
      ].sort(),
    );
  });

  it('encodes one (key, size) once however many ask at the same time', async () => {
    const { w, key } = withPicture();

    await Promise.all([1, 2, 3, 4].map(() => w.image.preview(key, 768)));

    expect(w.resizer.requests).toHaveLength(1);
  });

  it('serves a finished preview even when the index forgot the key', async () => {
    const w = makeProbeHub();
    const key = 'a'.repeat(32);
    w.images.files.set(`previews/${key}_256.webp`, Uint8Array.from([9]));

    expect(Array.from((await w.image.preview(key, 256)) ?? [])).toEqual([9]);
    expect(w.client.calls).toEqual([]);
  });

  it('encodes at most two pictures at once', async () => {
    const w = makeProbeHub();
    const keys = ['1', '2', '3', '4', '5'].map((n) => {
      const url = `${URL_A}${n}`;
      w.client.content.images[url] = pictureBytes('png', Number(n));
      return w.index.register(url);
    });

    await Promise.all(keys.map((key) => w.image.preview(key, 256)));

    expect(w.resizer.requests).toHaveLength(5);
    expect(w.resizer.peak()).toBe(2);
  });

  it('tells putOriginal which keys have a run in flight, itself included', async () => {
    const w = makeProbeHub();
    const picture = (n: number): string => {
      const url = `${URL_A}${String(n)}`;
      w.client.content.images[url] = pictureBytes('jpeg', n);
      return w.index.register(url);
    };
    const one = picture(1);
    const two = picture(2);

    await Promise.all([w.image.preview(one, 256), w.image.preview(two, 256)]);
    await w.image.preview(one, 768);

    expect(w.images.puts.map((put) => put.key)).toEqual([one, two]);
    expect(must(w.images.puts[0]).busy).toContain(one);
    expect(new Set(must(w.images.puts[1]).busy)).toEqual(new Set([one, two]));
  });

  it('hands putOriginal a live busy set: a preview that starts after the put is in it', async () => {
    const w = makeProbeHub();
    const picture = (n: number): string => {
      const url = `${URL_A}${String(n)}`;
      w.client.content.images[url] = pictureBytes('jpeg', n);
      return w.index.register(url);
    };
    const one = picture(1);
    const two = picture(2);

    const first = w.image.preview(one, 256);
    await settle();
    expect(w.images.puts).toHaveLength(1);
    const second = w.image.preview(two, 256);

    expect(must(w.images.puts[0]).live.has(two)).toBe(true);
    await Promise.all([first, second]);
    expect(must(w.images.puts[0]).live.size).toBe(0);
  });

  it('retries after a failed resize and leaves no preview behind', async () => {
    const { w, key } = withPicture();
    const toWebp = w.resizer.toWebp.bind(w.resizer);
    w.resizer.toWebp = () => Promise.reject(new Error('cannot decode'));

    await expect(w.image.preview(key, 256)).rejects.toThrow('cannot decode');
    expect([...w.images.files.keys()]).toEqual([`originals/${key}.png`]);

    w.resizer.toWebp = toWebp;
    expect(marker(await w.image.preview(key, 256))).toBe('WEBP');
    expect(w.client.calls).toEqual([`image:${URL_A}`]);
  });
});

describe('a request the browser drops', () => {
  it('stops the fetch when no other page waits for the picture', async () => {
    const { w, key } = withPicture();
    const release = w.client.hold('image');
    const dropped = new AbortController();
    const asked = w.image.preview(key, 256, dropped.signal);
    await settle();

    dropped.abort();
    await expect(asked).rejects.toThrow();
    release();
    await settle();

    expect(w.images.files.size).toBe(0);
    // a later request fetches the picture again
    expect(marker(await w.image.preview(key, 256))).toBe('WEBP');
    expect(w.client.calls).toEqual([`image:${URL_A}`, `image:${URL_A}`]);
  });

  it('goes on with the fetch while another page, of any size, still waits for it', async () => {
    const { w, key } = withPicture();
    const release = w.client.hold('image');
    const dropped = new AbortController();
    const first = w.image.preview(key, 256, dropped.signal);
    const second = w.image.original(key);
    await settle();

    dropped.abort();
    await expect(first).rejects.toThrow();
    release();

    expect((await second)?.type).toBe('png');
    expect(w.client.calls).toEqual([`image:${URL_A}`]);
  });
});
