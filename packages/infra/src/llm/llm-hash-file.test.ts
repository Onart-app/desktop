import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeLlmHashFile } from './llm-hash-file.ts';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'infra-llm-hash-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true, maxRetries: 5 });
});

describe('makeLlmHashFile', () => {
  it('saves hashes in the LoRA cache format and loads them back; a missing or broken file is empty', async () => {
    const file = join(dir, 'cache', 'llm.json');
    const cache = makeLlmHashFile(file);
    expect(await cache.load()).toEqual({});

    const records = {
      'e:\\models\\llm\\qwen.gguf': {
        sizeBytes: 3_500_000_000,
        mtimeMs: 1.7e12,
        sha256: 'ab'.repeat(32),
      },
    };
    await cache.save(records);

    expect(await cache.load()).toEqual(records);
    expect(JSON.parse(await readFile(file, 'utf8'))).toMatchObject({ version: 1, files: records });
    await writeFile(file, '{ broken');
    expect(await cache.load()).toEqual({});
  });

  it('keeps the last of saves made back to back: a purge’s forgetting is never overwritten by an older save', async () => {
    const file = join(dir, 'cache', 'llm.json');
    const cache = makeLlmHashFile(file);
    const record = (n: number) => ({
      [`e:\\models\\llm\\m${String(n)}.gguf`]: {
        sizeBytes: n,
        mtimeMs: n,
        sha256: 'ab'.repeat(32),
      },
    });
    // a download's hand-in and a background hash each save without waiting; the purge's save without the file comes last
    const saves = Array.from({ length: 20 }, (_, n) => cache.save(record(n)));
    const forgotten = cache.save({});

    await Promise.all([...saves, forgotten]);

    expect(await cache.load()).toEqual({});
  });
});
