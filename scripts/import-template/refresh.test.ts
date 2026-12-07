import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import { fixturePath } from './capture.ts';
import { differences, rebuildSeed, refreshSeed } from './refresh.ts';
import { entryDir, readSeed } from './write.ts';

import type { ObjectInfoFixture } from '../../packages/contracts/src/index.ts';
import type { RefreshDeps } from './refresh.ts';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PACKAGE = join('adapters', 'comfy-template');

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

const fixtureOf = async (): Promise<ObjectInfoFixture> =>
  JSON.parse(await readFile(fixturePath(REPO), 'utf8')) as ObjectInfoFixture;

/** A scratch repo holding a copy of the seed and the entries' reviews: the files `refresh` reads and writes. */
async function scratchRepo(): Promise<RefreshDeps & { seedFile: string; lines: string[] }> {
  const repoDir = await mkdtemp(join(tmpdir(), 'refresh-'));
  dirs.push(repoDir);
  await cp(join(REPO, PACKAGE, 'seed'), join(repoDir, PACKAGE, 'seed'), { recursive: true });
  await cp(join(REPO, PACKAGE, 'entries'), join(repoDir, PACKAGE, 'entries'), { recursive: true });
  const lines: string[] = [];
  return {
    repoDir,
    fixture: await fixtureOf(),
    out: (line) => lines.push(line),
    seedFile: join(repoDir, PACKAGE, 'seed', 'catalog.json'),
    lines,
  };
}

describe('the seed and its rebuild', () => {
  it('every committed entry equals its offline rebuild, field by field', async () => {
    const notes: string[] = [];
    const found = await rebuildSeed({
      repoDir: REPO,
      fixture: await fixtureOf(),
      out: (line) => notes.push(line),
    });
    expect(found.length).toBeGreaterThan(0);
    // a failure names the entry and the field: `<id>: manifest.limits.maxSide`
    expect(found.flatMap((one) => one.fields.map((field) => `${one.id}: ${field}`))).toEqual([]);
  });

  it('names the paths where two values differ', () => {
    expect(differences({ a: { b: 1, c: [1, 2] }, d: 1 }, { a: { b: 2, c: [1, 3] }, e: 1 })).toEqual(
      ['a.b', 'a.c[1]', 'd', 'e'],
    );
  });
});

describe('refresh', () => {
  it('rewrites nothing on a seed that equals its rebuild', async () => {
    const t = await scratchRepo();
    const before = await readFile(t.seedFile, 'utf8');
    expect(await refreshSeed(t)).toEqual([]);
    expect(await readFile(t.seedFile, 'utf8')).toBe(before);
  });

  it('rewrites the entry whose review changed and no other', async () => {
    const t = await scratchRepo();
    const id = 'flux1-dev';
    const reviewFile = join(entryDir(t.repoDir, id), 'review.json');
    const review = JSON.parse(await readFile(reviewFile, 'utf8')) as {
      limits: { maxSide: number };
    };
    await writeFile(
      reviewFile,
      JSON.stringify({ ...review, limits: { ...review.limits, maxSide: 4096 } }),
    );
    const before = (await readSeed(t.repoDir)).entries;
    expect(await refreshSeed(t, id)).toEqual([id]);
    const after = (await readSeed(t.repoDir)).entries;
    expect(after.map((one) => one.entry.manifest.id)).toEqual(
      before.map((one) => one.entry.manifest.id),
    );
    for (const [at, one] of after.entries()) {
      if (one.entry.manifest.id === id) {
        expect(one.entry.manifest.limits?.maxSide).toBe(4096);
        expect(one.thumb).toEqual(before[at]?.thumb);
        expect(one.entry.graphSha256).toBe(before[at]?.entry.graphSha256);
      } else {
        expect(one).toEqual(before[at]);
      }
    }
    // the seed now equals its rebuild again
    expect(await refreshSeed(t)).toEqual([]);
    expect(t.lines.join('\n')).toContain('refreshed flux1-dev: manifest.limits.maxSide');
  });

  it('refuses an id the seed does not hold', async () => {
    const t = await scratchRepo();
    await expect(refreshSeed(t, 'no-such-model')).rejects.toThrow('no entry no-such-model');
  });
});
