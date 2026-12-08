import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { encodePng } from '../stub/png.ts';
import { makeFrameFiles } from './frame-files.ts';
import { OWNED_FOLDER_FILE } from './owned-folder.ts';
import { makeAnimatedWebp, makeSampleImage, REFUSED_HEADERS } from './sample-images.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-files-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const png = (width: number, height: number): Buffer =>
  encodePng(width, height, new Uint8Array(width * height * 4));

describe('makeFrameFiles', () => {
  const files = makeFrameFiles();

  it('inspects a PNG: hash of the bytes, format and size', async () => {
    const file = join(dir, 'a.png');
    writeFileSync(file, png(16, 8));

    const info = await files.inspect(file);

    expect(info).toMatchObject({ format: 'png', width: 16, height: 8 });
    expect(info.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('says NOT_FOUND for a missing file and INVALID_INPUT for a non-image or a folder', async () => {
    writeFileSync(join(dir, 'a.txt'), 'hello');

    await expect(files.inspect(join(dir, 'gone.png'))).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(files.inspect(join(dir, 'a.txt'))).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
    await expect(files.inspect(dir)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('moves a file into new folders and never replaces one', async () => {
    const source = join(dir, 'engine.png');
    const target = join(dir, 'out', 'thread', 'frame.png');
    writeFileSync(source, 'one');

    await files.moveIn(source, target);

    expect(readFileSync(target, 'utf8')).toBe('one');
    expect(await files.exists(source)).toBe(false);
    writeFileSync(source, 'two');
    await expect(files.moveIn(source, target)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(readFileSync(target, 'utf8')).toBe('one');
    expect(readFileSync(source, 'utf8')).toBe('two');
  });

  it('moves a reference out of _refs into a .onart/refs it makes, then removes only the _refs left empty', async () => {
    const legacy = join(dir, '_refs');
    mkdirSync(legacy);
    writeFileSync(join(legacy, 'a.png'), 'one');
    writeFileSync(join(legacy, 'stray.txt'), 'the user’s');
    const target = join(dir, '.onart', 'refs', 'a.png');

    await files.moveIn(join(legacy, 'a.png'), target);

    expect(readFileSync(target, 'utf8')).toBe('one');
    expect(await files.removeEmptyFolder(legacy, dir)).toBe(false); // the stray keeps it
    rmSync(join(legacy, 'stray.txt'));
    expect(await files.removeEmptyFolder(legacy, dir)).toBe(true);
    expect(existsSync(legacy)).toBe(false);
    expect(await files.removeEmptyFolder(join(dir, '.onart', 'refs'), dir)).toBe(false); // it holds the reference
    expect(readdirSync(join(dir, '.onart'))).toEqual(['refs']);
  });

  it('lets exactly one of two writers racing for one name win, and loses no bytes', async () => {
    const target = join(dir, 'out', 'race.png');
    writeFileSync(join(dir, 'one.png'), 'one');
    writeFileSync(join(dir, 'two.png'), 'two');

    const results = await Promise.allSettled([
      files.moveIn(join(dir, 'one.png'), target),
      files.moveIn(join(dir, 'two.png'), target),
    ]);

    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
    const lost = results.find((result) => result.status === 'rejected');
    expect(lost).toMatchObject({ reason: { code: 'CONFLICT' } });
    const winner = results[0].status === 'fulfilled' ? 'one' : 'two';
    const loser = winner === 'one' ? 'two' : 'one';
    expect(readFileSync(target, 'utf8')).toBe(winner);
    expect(readFileSync(join(dir, `${loser}.png`), 'utf8')).toBe(loser); // the loser's file stays where it was
    expect(await files.exists(join(dir, `${winner}.png`))).toBe(false);
  });

  it('says NOT_FOUND for a missing source', async () => {
    await expect(
      files.moveIn(join(dir, 'gone.png'), join(dir, 'out', 'x.png')),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('copies once and leaves an existing target alone', async () => {
    const source = join(dir, 'ref.png');
    const target = join(dir, '.onart', 'refs', 'x.png');
    writeFileSync(source, 'one');

    await files.copyIn(source, target);
    writeFileSync(source, 'two');
    await files.copyIn(source, target);

    expect(readFileSync(target, 'utf8')).toBe('one');
    expect(await files.exists(source)).toBe(true);
  });

  it('fails a copyIn that must claim the name when the target is there, and leaves it', async () => {
    const source = join(dir, 'ref.png');
    const target = join(dir, 'out', 'x.png');
    writeFileSync(source, 'new');
    mkdirSync(join(dir, 'out'));
    writeFileSync(target, 'theirs');

    await expect(files.copyIn(source, target, { failIfExists: true })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(readFileSync(target, 'utf8')).toBe('theirs');

    const free = join(dir, 'out', 'y.png');
    await files.copyIn(source, free, { failIfExists: true });
    expect(readFileSync(free, 'utf8')).toBe('new');
    expect(readdirSync(join(dir, 'out')).sort()).toEqual(['x.png', 'y.png']);
  });

  it('lets two overlapping copyIn calls of the same bytes both succeed', async () => {
    const source = join(dir, 'src.png');
    const target = join(dir, '.onart', 'refs', 'x.png');
    writeFileSync(source, 'same bytes'.repeat(50_000));

    await Promise.all([files.copyIn(source, target), files.copyIn(source, target)]);

    expect(readFileSync(target, 'utf8')).toBe('same bytes'.repeat(50_000));
    expect(readdirSync(join(dir, '.onart', 'refs'))).toEqual(['x.png']);
  });

  it('writes text through a temp name and leaves no .part behind', async () => {
    const target = join(dir, 'a', 'frame.json');

    await files.writeText(target, '{"a":1}\n');

    expect(readFileSync(target, 'utf8')).toBe('{"a":1}\n');
    expect(readdirSync(join(dir, 'a'))).toEqual([OWNED_FOLDER_FILE, 'frame.json']);
  });

  it('refuses a text file under the anonymous session’s folder, whatever the spelling of its path, and writes elsewhere', async () => {
    const sealedFolder = join(dir, 'anonymous');
    const guarded = makeFrameFiles({ sealedFolder });

    for (const path of [
      join(sealedFolder, 'wsp_aaaaaaaaaa', 'frames', 'x.json'),
      join(sealedFolder, 'wsp_aaaaaaaaaa', '..', 'wsp_bbbbbbbbbb', 'x.json').toUpperCase(),
    ]) {
      await expect(guarded.writeText(path, 'plain prompt')).rejects.toMatchObject({
        code: 'CONFLICT',
        details: { reason: 'anonymous' },
      });
    }
    expect(existsSync(sealedFolder)).toBe(false);

    await guarded.writeText(join(dir, 'anonymous-not', 'x.json'), 'fine');
    expect(readFileSync(join(dir, 'anonymous-not', 'x.json'), 'utf8')).toBe('fine');
  });

  it('removes one file, and a file that is not there is fine', async () => {
    const target = join(dir, 'a', 'frame.png');
    mkdirSync(join(dir, 'a'));
    writeFileSync(target, 'bytes');
    writeFileSync(join(dir, 'a', 'other.png'), 'keep');

    await files.remove(target);
    await files.remove(target);

    expect(readdirSync(join(dir, 'a'))).toEqual(['other.png']);
  });

  it('reads only a missing path as absent: a stat that fails otherwise is thrown', async () => {
    writeFileSync(join(dir, 'a.png'), 'x');

    expect(await files.exists(join(dir, 'a.png'))).toBe(true);
    expect(await files.exists(join(dir, 'gone.png'))).toBe(false);
    expect(await files.exists(join(dir, 'a.png', 'below.png'))).toBe(false); // a file where a folder should be
    // a path the OS cannot even look up says nothing about the file
    await expect(files.exists(join(dir, 'bad\0name.png'))).rejects.toMatchObject({
      code: 'INTERNAL',
    });
  });

  it('refuses a folder and leaves it with its content', async () => {
    mkdirSync(join(dir, 'a'));
    writeFileSync(join(dir, 'a', 'x.png'), 'keep');

    await expect(files.remove(join(dir, 'a'))).rejects.toMatchObject({ code: 'INTERNAL' });

    expect(existsSync(join(dir, 'a', 'x.png'))).toBe(true);
  });

  it('removes an empty folder, never one that holds a file, and a missing folder is false', async () => {
    mkdirSync(join(dir, 'empty'));
    mkdirSync(join(dir, 'full'));
    writeFileSync(join(dir, 'full', 'x.png'), 'keep');

    expect(await files.removeEmptyFolder(join(dir, 'empty'), dir)).toBe(true);
    expect(await files.removeEmptyFolder(join(dir, 'full'), dir)).toBe(false);
    expect(await files.removeEmptyFolder(join(dir, 'nothing'), dir)).toBe(false);

    expect(existsSync(join(dir, 'empty'))).toBe(false);
    expect(readFileSync(join(dir, 'full', 'x.png'), 'utf8')).toBe('keep');
  });

  it('leaves a folder that holds only an empty folder (not recursive) and a plain file alone', async () => {
    mkdirSync(join(dir, 'outer', 'inner'), { recursive: true });
    writeFileSync(join(dir, 'file.txt'), 'x');

    expect(await files.removeEmptyFolder(join(dir, 'outer'), dir)).toBe(false);
    expect(await files.removeEmptyFolder(join(dir, 'file.txt'), dir)).toBe(false);

    expect(existsSync(join(dir, 'outer', 'inner'))).toBe(true);
    expect(existsSync(join(dir, 'file.txt'))).toBe(true);
  });

  it('does not follow a link to a folder: the link and its target stay', async (context) => {
    mkdirSync(join(dir, 'target'));
    writeFileSync(join(dir, 'target', 'x.png'), 'keep');
    try {
      symlinkSync(join(dir, 'target'), join(dir, 'link'), 'junction');
    } catch {
      context.skip();
      return;
    }

    expect(await files.removeEmptyFolder(join(dir, 'link'), dir)).toBe(false);

    expect(existsSync(join(dir, 'link'))).toBe(true);
    expect(readFileSync(join(dir, 'target', 'x.png'), 'utf8')).toBe('keep');
  });

  it('removes only the studio’s own temp files from a folder, and a folder that is not there has none', async () => {
    const trash = join(dir, '_trash');
    mkdirSync(join(trash, 'sub.0123abcd.part'), { recursive: true });
    writeFileSync(join(trash, 'a.png.0123abcd.part'), 'cut short');
    writeFileSync(join(trash, 'b.json.89abcdef.part'), 'cut short');
    writeFileSync(join(trash, 'c.png'), 'the frame');
    writeFileSync(join(trash, 'download.part'), 'not ours');
    writeFileSync(join(trash, 'd.png.0123abcd.part.txt'), 'not ours');

    expect(await files.removeTemps(trash)).toBe(2);
    expect(await files.removeTemps(join(dir, 'nothing'))).toBe(0);

    expect(readdirSync(trash).sort()).toEqual([
      'c.png',
      'd.png.0123abcd.part.txt',
      'download.part',
      'sub.0123abcd.part',
    ]);
  });

  it('leaves an empty folder that a link inside the root leads out of it, and still removes one in a root that is itself a link', async (context) => {
    const root = join(dir, 'root');
    mkdirSync(join(root, 'real', 'empty'), { recursive: true });
    mkdirSync(join(dir, 'outside', 'empty'), { recursive: true });
    try {
      symlinkSync(join(dir, 'outside'), join(root, 'jump'), 'junction');
      symlinkSync(root, join(dir, 'root-link'), 'junction');
    } catch {
      context.skip();
      return;
    }

    expect(await files.removeEmptyFolder(join(root, 'jump', 'empty'), root)).toBe(false);
    expect(existsSync(join(dir, 'outside', 'empty'))).toBe(true);
    expect(
      await files.removeEmptyFolder(
        join(dir, 'root-link', 'real', 'empty'),
        join(dir, 'root-link'),
      ),
    ).toBe(true);
    expect(existsSync(join(root, 'real', 'empty'))).toBe(false);
  });
});

describe('makeFrameFiles.inspect of every accepted format', () => {
  const files = makeFrameFiles();

  it('reports the size a viewer draws: a JPEG tagged orientation 6 is upright, height by width', async () => {
    const file = join(dir, 'phone.jpg');
    writeFileSync(
      file,
      await makeSampleImage({ format: 'jpeg', width: 40, height: 30, orientation: 6 }),
    );

    expect(await files.inspect(file)).toMatchObject({ width: 30, height: 40 });
  });
});

describe('makeFrameFiles.inspectBytes', () => {
  const files = makeFrameFiles();
  const refusal = async (bytes: Uint8Array) =>
    files.inspectBytes(bytes).then(
      () => undefined,
      (error: unknown) => error,
    );

  it.each(['png', 'jpeg', 'webp'] as const)(
    'reads a real %s: hash, size and alpha',
    async (format) => {
      const bytes = await makeSampleImage({
        format,
        width: 50,
        height: 20,
        alpha: format !== 'jpeg',
      });

      const info = await files.inspectBytes(bytes);

      expect(info).toEqual({
        sha256: createHash('sha256').update(bytes).digest('hex'),
        format,
        width: 50,
        height: 20,
        hasAlpha: format !== 'jpeg',
        ground: 'other', // the sample's edge is a colour, not near white
      });
    },
  );

  it('decodes a picture over 100 MB in memory: no temp file ever holds its raw pixels', async () => {
    const bytes = await makeSampleImage({ format: 'png', width: 6000, height: 6000 });
    const seen = new Set<string>();
    const look = setInterval(() => {
      for (const name of readdirSync(tmpdir())) {
        if (name.startsWith('vips-')) {
          seen.add(name);
        }
      }
    }, 1);

    await files.inspectBytes(bytes);
    clearInterval(look);

    expect([...seen]).toEqual([]);
  });

  it.each([
    ['a GIF', REFUSED_HEADERS.gif],
    ['plain text', Buffer.from('hello, not a picture')],
    ['nothing', Buffer.alloc(0)],
  ])('refuses %s as format', async (_name, bytes) => {
    expect(await refusal(bytes)).toMatchObject({
      code: 'INVALID_INPUT',
      details: { reason: 'format' },
    });
  });

  it('refuses an animated WebP as format', async () => {
    expect(await refusal(await makeAnimatedWebp())).toMatchObject({
      details: { reason: 'format' },
    });
  });

  it('refuses a PNG whose bytes are a JPEG (the sniff and the decoder must agree)', async () => {
    const jpeg = await makeSampleImage({ format: 'jpeg' });
    const lying = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      jpeg,
    ]);

    expect(await refusal(lying)).toMatchObject({ details: { reason: 'unreadable' } });
  });

  it('refuses a truncated PNG and JPEG as unreadable', async () => {
    for (const format of ['png', 'jpeg'] as const) {
      const bytes = await makeSampleImage({ format, width: 300, height: 300, seed: 9 });
      expect(await refusal(bytes.subarray(0, Math.floor(bytes.length / 2)))).toMatchObject({
        details: { reason: 'unreadable' },
      });
    }
  });

  it('refuses a picture over the pixel limit as too-large, without decoding it', async () => {
    // a header that claims 20000 x 20000 = 400 MP, over sharp's default limit of 268 MP
    const huge = await makeSampleImage({ format: 'png', width: 8, height: 8 });
    huge.writeUInt32BE(20_000, 16);
    huge.writeUInt32BE(20_000, 20);

    expect(await refusal(huge)).toMatchObject({ details: { reason: 'too-large' } });
  });
});

describe('makeFrameFiles.writeBytes', () => {
  const files = makeFrameFiles();

  it('writes the bytes under new folders and leaves no temp file', async () => {
    const target = join(dir, 'a', 'b', 'photo.jpg');
    const bytes = await makeSampleImage({ format: 'jpeg' });

    await files.writeBytes(target, bytes);

    expect(readFileSync(target).equals(bytes)).toBe(true);
    expect(readdirSync(join(dir, 'a', 'b'))).toEqual([OWNED_FOLDER_FILE, 'photo.jpg']);
  });

  it('never replaces: CONFLICT when the target exists, and the file is untouched', async () => {
    const target = join(dir, 'photo.png');
    writeFileSync(target, 'mine');

    await expect(files.writeBytes(target, Buffer.from('theirs'))).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(readFileSync(target, 'utf8')).toBe('mine');
  });

  it('lets exactly one of two writers racing for one name win: the first file is never replaced and no temp stays', async () => {
    const target = join(dir, 'out', 'race.png');

    const results = await Promise.allSettled([
      files.writeBytes(target, Buffer.from('one')),
      files.writeBytes(target, Buffer.from('two')),
    ]);

    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(results.find((result) => result.status === 'rejected')).toMatchObject({
      reason: { code: 'CONFLICT' },
    });
    expect(readFileSync(target, 'utf8')).toBe(results[0].status === 'fulfilled' ? 'one' : 'two');
    expect(readdirSync(join(dir, 'out'))).toEqual([OWNED_FOLDER_FILE, 'race.png']);
  });
});
