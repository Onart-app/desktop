import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeSampleImage } from '../files/sample-images.ts';
import { makeSharpResizer } from '../files/sharp-resizer.ts';
import { makeHubImageFiles } from './hub-images.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-hub-images-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const key = (digit: string): string => digit.repeat(32);
const KEY = key('a');
const NONE: ReadonlySet<string> = new Set();
const originals = (): string[] => readdirSync(join(dir, 'images', 'originals')).sort();

/** `size` bytes that sniff as a PNG: the signature, then filler. */
const png = (size: number): Uint8Array => {
  const bytes = new Uint8Array(size);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return bytes;
};

/** Backdates an original so the sweep sees it as used `ageSeconds` ago. */
const age = (name: string, ageSeconds: number): void => {
  const when = new Date(Date.now() - ageSeconds * 1000);
  utimesSync(join(dir, 'images', 'originals', name), when, when);
};

describe('makeHubImageFiles: previews', () => {
  it('writes one preview per size next to the original through the shared resizer, and reads them back', async () => {
    const files = makeHubImageFiles(join(dir, 'images'));
    const { path, type } = await files.putOriginal(
      KEY,
      await makeSampleImage({ format: 'png', width: 2400, height: 1600 }),
      NONE,
    );
    expect(type).toBe('png');
    expect(await files.readPreview(KEY, 256)).toBeNull();

    for (const size of [256, 768, 1600] as const) {
      await makeSharpResizer().toWebp({
        source: path,
        target: files.previewTarget(KEY, size),
        longSide: size,
      });
    }

    const sizes = await Promise.all(
      ([256, 768, 1600] as const).map(async (size) => {
        const bytes = await files.readPreview(KEY, size);
        expect(
          Buffer.from(bytes ?? [])
            .subarray(8, 12)
            .toString('latin1'),
        ).toBe('WEBP');
        const sharp = (await import('sharp')).default;
        const meta = await sharp(Buffer.from(bytes ?? [])).metadata();
        return meta.width;
      }),
    );
    expect(sizes).toEqual([256, 768, 1600]);
    expect(readdirSync(join(dir, 'images', 'previews')).sort()).toEqual(
      [256, 768, 1600].map((size) => `${KEY}_${String(size)}.webp`).sort(),
    );
  });
});

describe('makeHubImageFiles: originals', () => {
  it('names the file by what the bytes are and reads the type back', async () => {
    const files = makeHubImageFiles(join(dir, 'images'));
    const jpeg = await makeSampleImage({ format: 'jpeg', width: 40, height: 30 });
    const webp = await makeSampleImage({ format: 'webp', width: 40, height: 30 });

    expect(await files.readOriginal(KEY)).toBeNull();
    await files.putOriginal(key('1'), png(20), NONE);
    await files.putOriginal(key('2'), jpeg, NONE);
    await files.putOriginal(key('3'), webp, NONE);
    const stray = await files.putOriginal(key('4'), Uint8Array.from([1, 2, 3]), NONE);

    expect(originals()).toEqual([
      `${key('1')}.png`,
      `${key('2')}.jpeg`,
      `${key('3')}.webp`,
      `${key('4')}.bin`,
    ]);
    expect(stray.type).toBeUndefined();
    expect((await files.readOriginal(key('2')))?.type).toBe('jpeg');
    expect((await files.readOriginal(key('3')))?.bytes).toEqual(new Uint8Array(webp));
    expect(await files.readOriginal(key('4'))).toMatchObject({ type: undefined });
  });

  it('counts a read as a use: it sets the mtime', async () => {
    const files = makeHubImageFiles(join(dir, 'images'));
    await files.putOriginal(KEY, png(20), NONE);
    age(`${KEY}.png`, 3600);
    const before = statSync(join(dir, 'images', 'originals', `${KEY}.png`)).mtimeMs;

    await files.readOriginal(KEY);

    expect(statSync(join(dir, 'images', 'originals', `${KEY}.png`)).mtimeMs).toBeGreaterThan(
      before + 1000 * 3000,
    );
  });

  it('trims the oldest used originals to the cap, sparing the file just put and the busy keys', async () => {
    const files = makeHubImageFiles(join(dir, 'images'), { originalsCapBytes: 3000 });
    for (const [digit, ageSeconds] of [
      ['1', 500],
      ['2', 400],
      ['3', 300],
    ] as const) {
      await files.putOriginal(key(digit), png(1000), NONE);
      age(`${key(digit)}.png`, ageSeconds);
    }
    expect(originals()).toHaveLength(3);

    // 1 is the oldest but busy; 2 goes; the file just put (4) stays, so 4 + 1 + 3 = 3000 fits
    await files.putOriginal(key('4'), png(1000), new Set([key('1')]));

    expect(originals()).toEqual([`${key('1')}.png`, `${key('3')}.png`, `${key('4')}.png`]);
  });

  it('trims the oldest used previews to their own cap, skipping a busy key', async () => {
    const files = makeHubImageFiles(join(dir, 'images'), { previewsCapBytes: 2000 });
    const previews = join(dir, 'images', 'previews');
    mkdirSync(previews, { recursive: true });
    for (const [digit, ageSeconds] of [
      ['1', 500],
      ['2', 400],
      ['3', 300],
    ] as const) {
      const path = join(previews, `${key(digit)}_256.webp`);
      writeFileSync(path, new Uint8Array(1000));
      const when = new Date(Date.now() - ageSeconds * 1000);
      utimesSync(path, when, when);
    }

    // 1 is the oldest but busy; 2 goes, and the 2000 bytes left fit
    await files.putOriginal(key('4'), png(10), new Set([key('1')]));

    expect(readdirSync(previews).sort()).toEqual([`${key('1')}_256.webp`, `${key('3')}_256.webp`]);
  });

  it('keeps going to the next oldest when a file cannot be deleted', async () => {
    const files = makeHubImageFiles(join(dir, 'images'), { originalsCapBytes: 2000 });
    await files.putOriginal(key('1'), png(1000), NONE);
    age(`${key('1')}.png`, 500);
    // a folder where a file is expected cannot be unlinked, as a locked file cannot be on Windows; it is the oldest
    mkdirSync(join(dir, 'images', 'originals', `${key('2')}.png`));
    writeFileSync(join(dir, 'images', 'originals', `${key('2')}.png`, 'x'), 'x');
    age(`${key('2')}.png`, 900);
    await files.putOriginal(key('3'), png(1000), NONE);
    age(`${key('3')}.png`, 300);

    await files.putOriginal(key('4'), png(1000), NONE);

    expect(originals()).toContain(`${key('2')}.png`);
    expect(originals()).not.toContain(`${key('1')}.png`);
    expect(originals()).toContain(`${key('4')}.png`);
  });

  it('never loses an original that a run has marked busy, however many puts race it', async () => {
    const files = makeHubImageFiles(join(dir, 'images'), { originalsCapBytes: 1 });
    await files.putOriginal(key('1'), png(500), NONE);
    age(`${key('1')}.png`, 900);

    await Promise.all(
      ['2', '3', '4'].map((digit) =>
        files.putOriginal(key(digit), png(500), new Set(['1', '2', '3', '4'].map(key))),
      ),
    );

    expect(originals()).toEqual(['1', '2', '3', '4'].map((digit) => `${key(digit)}.png`));
  });

  it('reads busy live: a key that becomes busy while the trim runs is spared', async () => {
    const files = makeHubImageFiles(join(dir, 'images'), { originalsCapBytes: 1 });
    await files.putOriginal(key('2'), png(500), NONE);
    age(`${key('2')}.png`, 900);
    await files.putOriginal(key('1'), png(500), new Set([key('1')]));
    age(`${key('1')}.png`, 800);
    // the run for 1 starts once 2 is gone, i.e. after the trim began; a copy taken at the put would miss it
    const late = {
      has: (value: string) =>
        value === key('1') && !existsSync(join(dir, 'images', 'originals', `${key('2')}.png`)),
    } as ReadonlySet<string>;

    await files.putOriginal(key('3'), png(500), late);

    expect(originals()).toEqual([`${key('1')}.png`, `${key('3')}.png`]);
  });

  it('lets a key that is not 32 hex reach no path', async () => {
    const files = makeHubImageFiles(join(dir, 'images'));

    expect(await files.readOriginal('../secret')).toBeNull();
    expect(await files.readPreview('../secret', 256)).toBeNull();
    expect(() => files.previewTarget('../secret', 256)).toThrow();
    await expect(files.putOriginal('../secret', png(20), NONE)).rejects.toThrow();
    expect(existsSync(join(dir, 'secret.png'))).toBe(false);
  });
});
