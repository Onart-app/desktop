import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeHubCacheFiles } from './hub-cache-files.ts';

import type { HubRepoRaw } from '@onart/core';

const HI = [{ t: 'p' as const, children: [{ t: 'text' as const, text: 'Hi' }] }];

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-hub-cache-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const REPO: HubRepoRaw = {
  id: 'alice/ink',
  author: 'alice',
  likes: 3,
  downloads: 9,
  tags: ['lora'],
  gated: false,
  widget: [{ prompt: 'a cat', image: 'https://huggingface.co/alice/ink/resolve/main/a.png' }],
  siblings: [{ path: 'ink.safetensors', bytes: 12, sha256: 'a'.repeat(64) }],
  sha: 'b'.repeat(40),
};

describe('makeHubCacheFiles', () => {
  it('stores and reads a list, a repo with its README and a header, with their times', async () => {
    const cache = makeHubCacheFiles(dir);
    const header = {
      header: {
        metadata: { trigger_word: 'ink' },
        tensors: [{ key: 'blocks.0.to_q', shape: [32, 4096] }],
      },
    };

    await cache.putList('Qwen/Qwen-Image-2.1', { at: 11, data: [REPO] });
    await cache.putRepo('alice/ink', {
      at: 22,
      data: { repo: REPO, readme: { revision: REPO.sha ?? '', doc: HI } },
    });
    await cache.putHeader('a'.repeat(64), { at: 33, data: header });
    await cache.putHeader('c'.repeat(64), { at: 34, data: { error: 'Not a LoRA' } });

    expect(await cache.list('Qwen/Qwen-Image-2.1')).toEqual({ at: 11, data: [REPO] });
    expect(await cache.repo('alice/ink')).toEqual({
      at: 22,
      data: { repo: REPO, readme: { revision: REPO.sha, doc: HI } },
    });
    expect(await cache.header('a'.repeat(64))).toEqual({ at: 33, data: header });
    expect(await cache.header('c'.repeat(64))).toEqual({ at: 34, data: { error: 'Not a LoRA' } });
    expect(readdirSync(join(dir, 'lists'))).toEqual(['Qwen__Qwen-Image-2.1.json']);
    expect(readdirSync(join(dir, 'repos'))).toEqual(['alice__ink.json']);
  });

  it('keeps the verdicts in one record and reads a broken one as none', async () => {
    const cache = makeHubCacheFiles(dir);
    expect(await cache.verdicts()).toBeUndefined();

    const data = {
      'k\u0000one': { compatibility: 'incompatible', reason: 'Another model' },
    } as const;
    await cache.putVerdicts({ at: 5, data });
    expect(await cache.verdicts()).toEqual({ at: 5, data });

    writeFileSync(
      join(dir, 'verdicts.json'),
      '{"version":1,"at":5,"data":{"x":{"compatibility":"nope"}}}',
    );
    expect(await cache.verdicts()).toBeUndefined();
  });

  it('replaces a record and leaves no temp file behind', async () => {
    const cache = makeHubCacheFiles(dir);

    await cache.putList('Qwen/Qwen-Image-2.1', { at: 1, data: [REPO] });
    await cache.putList('Qwen/Qwen-Image-2.1', { at: 2, data: [] });

    expect(await cache.list('Qwen/Qwen-Image-2.1')).toEqual({ at: 2, data: [] });
    expect(readdirSync(join(dir, 'lists'))).toEqual(['Qwen__Qwen-Image-2.1.json']);
  });

  it('keeps a base model’s list and the newest wide searches: the oldest search goes', async () => {
    const cache = makeHubCacheFiles(dir);
    const key = (n: number) => `search__${n.toString(16).padStart(16, '0')}`;

    await cache.putList('Qwen/Qwen-Image-2.1', { at: 1, data: [] });
    await cache.putList(key(0), { at: 1, data: [] });
    utimesSync(join(dir, 'lists', `${key(0)}.json`), new Date(1_000), new Date(1_000));
    for (let n = 1; n <= 32; n += 1) {
      await cache.putList(key(n), { at: 1, data: [] });
    }

    const names = readdirSync(join(dir, 'lists'));
    expect(names).toHaveLength(33);
    expect(names).toContain('Qwen__Qwen-Image-2.1.json');
    expect(names).not.toContain(`${key(0)}.json`);
  });

  it('stores a Civitai list under its hashed key', async () => {
    const cache = makeHubCacheFiles(dir);
    const key = `civitai__${'0'.repeat(16)}`;

    await cache.putList(key, { at: 4, data: [REPO] });

    expect(await cache.list(key)).toEqual({ at: 4, data: [REPO] });
  });

  it('reads a missing, broken or out-of-shape file as a miss', async () => {
    const cache = makeHubCacheFiles(dir);
    mkdirSync(join(dir, 'lists'), { recursive: true });
    mkdirSync(join(dir, 'repos'), { recursive: true });
    writeFileSync(join(dir, 'lists', 'Qwen__Qwen-Image-2.1.json'), '{"version":1,"at":1,"data":[');
    writeFileSync(
      join(dir, 'repos', 'alice__ink.json'),
      JSON.stringify({ version: 1, at: 1, data: { repo: { id: 5 } } }),
    );
    writeFileSync(
      join(dir, 'repos', 'bob__x.json'),
      JSON.stringify({ version: 2, at: 1, data: {} }),
    );

    expect(await cache.list('Qwen/Qwen-Image-2.1')).toBeUndefined();
    expect(await cache.list('Other/Base')).toBeUndefined();
    expect(await cache.repo('alice/ink')).toBeUndefined();
    expect(await cache.repo('bob/x')).toBeUndefined();
    // a README kept as plain text by an older studio is read again, as a document
    writeFileSync(
      join(dir, 'repos', 'old__card.json'),
      JSON.stringify({
        version: 1,
        at: 1,
        data: { repo: REPO, readme: { revision: 'x', text: 'Hi' } },
      }),
    );
    expect(await cache.repo('old/card')).toBeUndefined();
    expect(await cache.header('d'.repeat(64))).toBeUndefined();
  });

  it('never builds a path from a key that is not a repo id or a sha256', async () => {
    const cache = makeHubCacheFiles(dir);

    expect(await cache.repo('../../escape')).toBeUndefined();
    expect(await cache.header('../escape')).toBeUndefined();
    await expect(cache.putRepo('../escape', { at: 1, data: { repo: REPO } })).rejects.toThrow();
    await expect(cache.putHeader('nope', { at: 1, data: { error: 'x' } })).rejects.toThrow();
    expect(existsSync(join(dir, 'repos'))).toBe(false);
  });
});
