import { describe, expect, it } from 'vitest';

import { detailOf, fakeFamily, BUDGET, readOf } from '../testing/hub.ts';
import { makeHubTime, makeMemoryHubCache } from '../../hub/testing/index.ts';
import { makeHubRows } from './hub-rows.ts';

import type { HubList } from './hub-source.ts';
import type { FakeRepo } from '../testing/hub.ts';
import type { HubRepoRaw } from '../../hub/index.ts';
import type { LocalRead } from '@onart/contracts';

/** How many repos the list holds: about what the catalog lists. */
const REPOS = 1_500;

const repoOf = (n: number): FakeRepo => ({
  id: `acme/m${String(n)}`,
  files: [{ path: 'm.safetensors', gib: 6.9, shapes: 'sdxl' }],
});

/** A list of `REPOS` repos whose details and headers the cache holds, and a count of the cache's reads. */
async function world() {
  const time = makeHubTime('2026-11-16T10:00:00.000Z');
  const memory = makeMemoryHubCache<HubRepoRaw, LocalRead>();
  const reads = { repos: [] as string[], headers: [] as string[] };
  const at = time.clock.now().getTime();
  const repos = Array.from({ length: REPOS }, (_, n) => detailOf(repoOf(n)));
  for (const repo of repos) {
    await memory.putRepo(repo.id, { at, data: { repo } });
    for (const file of repo.siblings) {
      if (file.sha256 !== undefined) {
        await memory.putHeader(file.sha256, { at, data: readOf('sdxl') });
      }
    }
  }
  const list: HubList = { repos, fetchedAt: at };
  const build = () =>
    makeHubRows({
      cache: {
        list: (key) => memory.list(key),
        repo: (id) => {
          reads.repos.push(id);
          return memory.repo(id);
        },
        header: (sha) => {
          reads.headers.push(sha);
          return memory.header(sha);
        },
      },
      clock: time.clock,
      timers: time.timers,
      source: { catalog: () => Promise.resolve(list), search: () => Promise.resolve(list) },
      family: fakeFamily,
      changed: () => undefined,
    });
  return { memory, reads, repos, build };
}

describe('the rows of a long list', () => {
  it('read the record and headers of the one repo that changed, and show the rest as they were', async () => {
    const { memory, reads, repos, build } = await world();
    const rows = build();
    const before = (await rows.rows({ budget: BUDGET })).rows;
    expect(before).toHaveLength(REPOS);
    const changed = repos[7];
    const header = changed?.siblings[0]?.sha256;
    if (changed === undefined || header === undefined) {
      throw new Error('seed');
    }
    await memory.putHeader(header, { at: 0, data: readOf('unknown') });
    reads.repos.length = 0;
    reads.headers.length = 0;

    rows.bump([changed.id]);
    const after = (await rows.rows({ budget: BUDGET })).rows;

    expect(reads.repos).toEqual([changed.id]);
    expect(reads.headers).toEqual([header]);
    expect(after[7]).not.toEqual(before[7]);
    expect(after.filter((_, place) => place !== 7)).toEqual(
      before.filter((_, place) => place !== 7),
    );
    // the same rows a builder that read every file would show
    expect((await build().rows({ budget: BUDGET })).rows).toEqual(after);
  });

  it('read every record again when the whole list is out of date', async () => {
    const { reads, build } = await world();
    const rows = build();
    await rows.rows({ budget: BUDGET });
    reads.repos.length = 0;

    rows.bump();
    await rows.rows({ budget: BUDGET });

    expect(reads.repos).toHaveLength(REPOS);
  });
});
