import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeFinishedFiles, makePartFiles } from './part-files.ts';

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'part-files-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
});

/** A file of `size` bytes at `<root>/<path>`, its folders made. */
const put = (path: string, size = 10): void => {
  const at = join(root, ...path.split('/'));
  mkdirSync(join(at, '..'), { recursive: true });
  writeFileSync(at, Buffer.alloc(size, 1));
};

describe('makePartFiles', () => {
  it('lists the .part files below a folder and nothing else', async () => {
    put('loras/hf/acme/ink/x.safetensors.part', 7);
    put('loras/hf/acme/ink/styles/y.safetensors.part', 9);
    put('loras/hf/acme/ink/done.safetensors', 5);
    put('loras/hf/acme/ink/notes.txt');
    mkdirSync(join(root, 'loras', 'hf', 'acme', 'ink', 'dir.part'));

    const found = await makePartFiles().scan(root, 'loras/hf');

    expect(found.toSorted((a, b) => a.path.localeCompare(b.path))).toEqual([
      { path: 'acme/ink/styles/y.safetensors', sizeBytes: 9 },
      { path: 'acme/ink/x.safetensors', sizeBytes: 7 },
    ]);
  });

  it('answers a missing folder as holding none, and the size of one .part', async () => {
    put('vae/ae.safetensors.part', 12);

    expect(await makePartFiles().scan(root, 'llm/hf')).toEqual([]);
    expect(await makePartFiles().size(root, 'vae', 'ae.safetensors')).toBe(12);
    expect(await makePartFiles().size(root, 'vae', 'other.safetensors')).toBeUndefined();
  });

  it('deletes the .part of one file and leaves everything beside it', async () => {
    put('vae/ae.safetensors.part');
    put('vae/ae.safetensors', 3);
    put('vae/other.safetensors.part');
    mkdirSync(join(root, 'vae', 'folder.safetensors.part'));
    const parts = makePartFiles();

    expect(await parts.remove(root, 'vae', 'ae.safetensors')).toBe(true);
    expect(await parts.remove(root, 'vae', 'ae.safetensors')).toBe(false);
    expect(await parts.remove(root, 'vae', 'folder.safetensors')).toBe(false);

    expect(existsSync(join(root, 'vae', 'ae.safetensors.part'))).toBe(false);
    expect(existsSync(join(root, 'vae', 'ae.safetensors'))).toBe(true);
    expect(existsSync(join(root, 'vae', 'other.safetensors.part'))).toBe(true);
    expect(existsSync(join(root, 'vae', 'folder.safetensors.part'))).toBe(true);
  });

  it('refuses a folder that climbs out of the root', async () => {
    const parts = makePartFiles();

    await expect(parts.remove(root, '../outside', 'x.safetensors')).rejects.toThrow();
    await expect(parts.size(root, 'vae/../../x', 'x.safetensors')).rejects.toThrow();
  });
});

describe('makeFinishedFiles', () => {
  it('deletes the one regular file it is named and leaves its neighbours, a folder and a path outside the root', async () => {
    put('llm/hf/acme/chat-GGUF/chat-00001-of-00003.gguf', 4);
    put('llm/hf/acme/chat-GGUF/chat-00002-of-00003.gguf', 4);
    put('llm/hf/acme/chat-GGUF/chat-00003-of-00003.gguf.part', 4);
    mkdirSync(join(root, 'llm', 'hf', 'acme', 'chat-GGUF', 'dir.gguf'));
    const finished = makeFinishedFiles();
    const folder = 'llm/hf/acme/chat-GGUF';

    expect(await finished.remove(root, folder, 'chat-00001-of-00003.gguf')).toBe(true);
    expect(await finished.remove(root, folder, 'chat-00001-of-00003.gguf')).toBe(false);
    expect(await finished.remove(root, folder, 'dir.gguf')).toBe(false);
    await expect(finished.remove(root, '../outside', 'x.gguf')).rejects.toThrow();

    expect(existsSync(join(root, ...folder.split('/'), 'chat-00001-of-00003.gguf'))).toBe(false);
    expect(existsSync(join(root, ...folder.split('/'), 'chat-00002-of-00003.gguf'))).toBe(true);
    expect(existsSync(join(root, ...folder.split('/'), 'chat-00003-of-00003.gguf.part'))).toBe(
      true,
    );
    expect(existsSync(join(root, ...folder.split('/'), 'dir.gguf'))).toBe(true);
  });
});
