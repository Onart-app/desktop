import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeFakeGguf } from './fake-gguf.ts';
import { makeLlmFiles } from './llm-files.ts';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'infra-llm-files-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true, maxRetries: 5 });
});

const put = async (root: string, id: string, bytes: Uint8Array | string): Promise<string> => {
  const file = join(root, 'llm', ...id.split('/'));
  await mkdir(join(file, '..'), { recursive: true });
  await writeFile(file, bytes);
  return file;
};

describe('makeLlmFiles', () => {
  it('lists .gguf files under <root>/llm of each root, with / ids, in root order', async () => {
    const own = join(dir, 'own');
    const shared = join(dir, 'shared');
    const q6 = await put(own, 'Qwen3.5-4B-Q6_K.gguf', 'q6');
    await put(own, 'mmproj-F16.GGUF', 'mm');
    await put(own, 'hf/unsloth/gemma-4-E4B-it-GGUF/gemma-4-E4B-it-Q4_K_M.gguf', 'gemma');
    await put(own, 'notes.txt', 'not a model');
    await put(own, 'hf/unsloth/x/model.gguf.part', 'half');
    await put(shared, 'other.gguf', 'o');
    await mkdir(join(dir, 'empty'), { recursive: true });

    const files = await makeLlmFiles().scan([
      { path: own, readOnly: false },
      { path: join(dir, 'empty'), readOnly: true },
      { path: join(dir, 'missing'), readOnly: true },
      { path: shared, readOnly: true },
    ]);

    expect(files.map((file) => [file.id, file.bytes, file.root.readOnly])).toEqual([
      ['hf/unsloth/gemma-4-E4B-it-GGUF/gemma-4-E4B-it-Q4_K_M.gguf', 5, false],
      ['mmproj-F16.GGUF', 2, false],
      ['Qwen3.5-4B-Q6_K.gguf', 2, false],
      ['other.gguf', 1, true],
    ]);
    expect(files.find((file) => file.id === 'Qwen3.5-4B-Q6_K.gguf')).toMatchObject({
      path: q6,
      root: { path: own },
    });
    expect(files.every((file) => file.mtimeMs > 0)).toBe(true);
  });

  it('does not follow a link to a folder', async () => {
    const root = join(dir, 'own');
    await put(join(dir, 'elsewhere'), 'secret.gguf', 's');
    await mkdir(join(root, 'llm'), { recursive: true });
    const linked = await symlink(
      join(dir, 'elsewhere', 'llm'),
      join(root, 'llm', 'link'),
      'junction',
    ).then(
      () => true,
      () => false,
    );

    const files = await makeLlmFiles().scan([{ path: root, readOnly: false }]);

    expect(linked || files.length === 0).toBe(true);
    expect(files).toEqual([]);
  });

  it('reads the first bytes of a file, fewer when it is shorter, and fails for a missing file', async () => {
    const bytes = makeFakeGguf({ architecture: 'qwen35', padTo: 5000 });
    const file = await put(dir, 'a.gguf', bytes);
    const files = makeLlmFiles();

    const head = await files.headBytes(file, 64);
    const all = await files.headBytes(file, 100_000);

    expect(Buffer.from(head).toString('latin1', 0, 4)).toBe('GGUF');
    expect(head).toHaveLength(64);
    expect(all).toHaveLength(5000);
    await expect(files.headBytes(join(dir, 'nope.gguf'), 8)).rejects.toThrow();
  });

  it('hashes a file as lowercase sha256 and stops on an abort', async () => {
    const file = await put(dir, 'a.gguf', 'hello gguf');
    const files = makeLlmFiles();

    expect(await files.hash(file)).toBe(createHash('sha256').update('hello gguf').digest('hex'));
    const aborted = AbortSignal.abort();
    await expect(files.hash(file, aborted)).rejects.toMatchObject({ name: 'AbortError' });
  });
});
