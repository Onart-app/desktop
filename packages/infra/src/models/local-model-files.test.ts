import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeLocalModelFiles, makeLocalModelStore } from './local-model-files.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-local-models-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const put = (path: string, content = 'x'): void => {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, content);
};

describe('makeLocalModelFiles', () => {
  it('lists the model files below a folder at any depth, named as the engine lists them, and writes nothing', async () => {
    put(join(dir, 'checkpoints', 'a.safetensors'));
    put(join(dir, 'checkpoints', 'sub', 'b.ckpt'));
    put(join(dir, 'checkpoints', 'notes.txt'));
    put(join(dir, 'checkpoints', 'empty.safetensors'), '');
    const before = readdirSync(dir, { recursive: true }).toSorted();

    const found = await makeLocalModelFiles().list(dir, 'checkpoints');

    expect(found.map((file) => file.file)).toEqual(['a.safetensors', 'sub\\b.ckpt']);
    expect(found[0]).toMatchObject({ root: dir, place: 'checkpoints', bytes: 1 });
    expect(readdirSync(dir, { recursive: true }).toSorted()).toEqual(before);
    expect(await makeLocalModelFiles().list(dir, 'unet')).toEqual([]);
  });
});

describe('makeLocalModelStore', () => {
  it('keeps the list in one file, reads a file that is no list as none, and replaces it whole', async () => {
    const path = join(dir, 'cache', 'local-models.json');
    const store = makeLocalModelStore(path);
    expect(await store.read()).toEqual([]);
    const file = {
      root: dir,
      place: 'checkpoints' as const,
      file: 'a.safetensors',
      path: join(dir, 'a'),
      bytes: 1,
      mtimeMs: 1,
      read: { kind: 'headerless' as const },
    };

    await store.write([file]);
    expect(await store.read()).toEqual([file]);

    writeFileSync(path, '{ not json');
    expect(await store.read()).toEqual([]);
    await store.write([]);
    expect(readdirSync(join(dir, 'cache'))).toEqual(['local-models.json']);
  });
});
