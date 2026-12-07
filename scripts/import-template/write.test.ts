import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { prettyJson, putSeedEntry, readEntryJson, readSeed } from './write.ts';

import type { SeedEntry } from './write.ts';

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('prettyJson', () => {
  it('formats the way prettier checks the repo', async () => {
    const text = await prettyJson(join(import.meta.dirname, 'x.json'), {
      a: [1, 2, 3],
      b: { c: 'd' },
    });
    expect(text).toBe('{ "a": [1, 2, 3], "b": { "c": "d" } }\n');
  });
});

describe('the seed file', () => {
  const seedEntry = (id: string, graphSha256: string): SeedEntry =>
    ({
      entry: { manifest: { id }, graphSha256 },
      thumb: { mime: 'image/webp', base64: 'AA==' },
    }) as never;

  it('takes an entry in id order, replaces the one of the same id and hash, and keeps another version', async () => {
    const repo = await mkdtemp(join(tmpdir(), 'seed-'));
    dirs.push(repo);
    expect(await readSeed(repo)).toEqual({ entries: [] });

    await putSeedEntry(repo, seedEntry('b-two', 'h1'));
    await putSeedEntry(repo, seedEntry('a-one', 'h1'));
    await putSeedEntry(repo, seedEntry('b-two', 'h2'));
    const ids = await putSeedEntry(repo, {
      ...seedEntry('b-two', 'h1'),
      thumb: { mime: 'image/webp', base64: 'BB==' },
    });

    expect(ids).toEqual(['a-one', 'b-two']);
    const { entries } = await readSeed(repo);
    expect(entries.map((one) => `${one.entry.manifest.id}/${one.entry.graphSha256}`)).toEqual([
      'a-one/h1',
      'b-two/h1',
      'b-two/h2',
    ]);
    expect(entries[1]?.thumb?.base64).toBe('BB==');
    expect(((await readEntryJson(repo, 'b-two')) as { graphSha256: string }).graphSha256).toBe(
      'h2',
    );
  });
});
