import { mkdir, mkdtemp, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeCacheTrim } from './cache-trim.ts';
import { makeHubCacheFiles } from './hub-cache-files.ts';
import { makeHubForgetter } from './hub-forget.ts';

import type { HubRepoRaw } from '@onart/core';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'infra-cache-trim-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true, maxRetries: 5 });
});

const hash = (digit: string): string => digit.repeat(64);

const repoOf = (id: string, ...hashes: string[]): HubRepoRaw => ({
  id,
  author: id.split('/')[0] ?? 'owner',
  likes: 1,
  downloads: 1,
  tags: [],
  gated: false,
  widget: [],
  siblings: hashes.map((sha256, n) => ({ path: `f${String(n)}.safetensors`, sha256 })),
});

/** A cache record file `age` seconds old. */
async function record(folder: string, name: string, data: unknown, age: number): Promise<void> {
  await mkdir(join(dir, folder), { recursive: true });
  const path = join(dir, folder, `${name}.json`);
  await writeFile(path, JSON.stringify({ version: 1, at: 1, data }));
  const when = new Date(Date.now() - age * 1000);
  await utimes(path, when, when);
}

const names = async (folder: string): Promise<string[]> =>
  (await readdir(join(dir, folder))).map((name) => name.replace(/\.json$/, '')).sort();

describe('the trim of a hub cache', () => {
  it('keeps every record a cached list or an installed file names, and the headers of the records kept', async () => {
    await record('lists', 'base', [repoOf('a/listed')], 0);
    await record('repos', 'a__listed', { repo: repoOf('a/listed', hash('1')) }, 900);
    await record('repos', 'a__installed', { repo: repoOf('a/installed', hash('2')) }, 800);
    await record('repos', 'a__loose-old', { repo: repoOf('a/loose-old', hash('3')) }, 700);
    await record('repos', 'a__loose-new', { repo: repoOf('a/loose-new', hash('4')) }, 100);
    await record('headers', hash('1'), { header: 1 }, 900);
    await record('headers', hash('5'), { header: 5 }, 800);
    await record('headers', hash('6'), { header: 6 }, 700);
    await record('headers', hash('7'), { header: 7 }, 100);
    const { trim } = makeCacheTrim(dir, {
      kept: 3,
      installed: () => ({ repos: ['a/installed'], headers: [hash('5')] }),
    });

    await trim();

    // the list's and the installed repo stay though they are the oldest; of the loose ones the oldest goes
    expect(await names('repos')).toEqual(['a__installed', 'a__listed', 'a__loose-new']);
    // a header a kept record or an installed file names stays; of the loose ones the oldest goes
    expect(await names('headers')).toEqual([hash('1'), hash('5'), hash('7')]);
  });

  it('leaves a cache within its bound untouched', async () => {
    await record('repos', 'a__one', { repo: repoOf('a/one') }, 100);
    await record('headers', hash('1'), { header: 1 }, 100);

    await makeCacheTrim(dir, { kept: 2 }).trim();

    expect(await names('repos')).toEqual(['a__one']);
    expect(await names('headers')).toEqual([hash('1')]);
  });

  it('runs after a list is stored', async () => {
    const cache = makeHubCacheFiles(dir, { kept: 1 });
    await record('repos', 'a__old', { repo: repoOf('a/old') }, 900);
    await record('repos', 'a__new', { repo: repoOf('a/new') }, 100);

    await cache.putList('a/base', { at: 1, data: [repoOf('a/new')] });
    await cache.trim();

    expect(await names('repos')).toEqual(['a__new']);
  });

  it('answers a stored list while a trim is held, and a second refresh starts no second trim', async () => {
    let started = 0;
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const cache = makeHubCacheFiles(dir, {
      kept: 1,
      installed: async () => {
        started += 1;
        await held;
        return { repos: [], headers: [] };
      },
    });
    await record('repos', 'a__old', { repo: repoOf('a/old') }, 900);
    await record('repos', 'a__new', { repo: repoOf('a/new') }, 100);

    await cache.putList('a/base', { at: 1, data: [repoOf('a/new')] });
    await cache.putList('a/other', { at: 1, data: [repoOf('a/new')] });
    expect(started).toBe(1);
    expect(await names('repos')).toEqual(['a__new', 'a__old']);

    release();
    await cache.trim();
    expect(await names('repos')).toEqual(['a__new']);
    await cache.putList('a/third', { at: 1, data: [repoOf('a/new')] });
    expect(started).toBe(1);
  });
});

describe('what the studio forgets of a deleted diffusion file', () => {
  it('drops its header from the diffusion cache as from the other two', async () => {
    for (const folder of ['headers', 'llm/headers', 'diffusion/headers']) {
      await record(folder, hash('9'), { header: 9 }, 10);
      await record(folder, hash('8'), { header: 8 }, 10);
    }

    await makeHubForgetter(dir).dropHeaders([hash('9')]);

    for (const folder of ['headers', 'llm/headers', 'diffusion/headers']) {
      expect(await names(folder)).toEqual([hash('8')]);
    }
  });
});
