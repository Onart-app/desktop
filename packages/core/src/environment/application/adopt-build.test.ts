import { describe, expect, it } from 'vitest';

import { findReusableBuilds } from './adopt-build.ts';

import type { InstalledEnvironment, ShippedEnvironment } from '../domain/environment-status.ts';

const PIN: ShippedEnvironment = { version: 'v0.40.0', commit: 'aaa', lock: 'l1', packs: [] };
const build = (over: Partial<InstalledEnvironment> = {}): InstalledEnvironment => ({
  version: 'v0.40.0',
  commit: 'aaa',
  lock: 'l1',
  packs: [],
  build: 'cu130',
  ...over,
});

/** Builds by home, each with the time of its record; `kept` are those another copy uses, `root` the folder builds go to. */
const sources = (
  homes: Record<string, { at: number; build: InstalledEnvironment | undefined }>,
  { kept = [], root = 'R/engines' }: { kept?: readonly string[]; root?: string } = {},
) => ({
  siblings: () => Promise.resolve(Object.keys(homes)),
  read: (home: string) => Promise.resolve(homes[home]?.build),
  shipped: () => Promise.resolve<ShippedEnvironment | undefined>(PIN),
  recordedAt: (home: string) => Promise.resolve(homes[home]?.at ?? 0),
  inPlace: (home: string) => home.startsWith(`${root}/`),
  kept: (home: string) => kept.includes(home),
});

describe('findReusableBuilds', () => {
  it('takes the newest complete build of the pin and names the other copies of it', async () => {
    const found = await findReusableBuilds(
      sources({
        'R/comfy-a': { at: 1, build: build() },
        'R/comfy-a-2': { at: 3, build: build() },
        'R/comfy-a-3': { at: 2, build: build() },
        'R/comfy-old': { at: 9, build: build({ commit: 'zzz' }) },
      }),
      'cu130',
    );
    expect(found).toEqual({ taken: 'R/comfy-a-2', duplicates: ['R/comfy-a-3', 'R/comfy-a'] });
  });

  it('takes none when no build matches the pin, has a record, or holds the torch build of the run', async () => {
    const homes = {
      'R/behind': { at: 1, build: build({ lock: 'old' }) },
      'R/unfinished': { at: 2, build: undefined },
      'R/other-torch': { at: 3, build: build({ build: 'cpu' }) },
    };
    expect(await findReusableBuilds(sources(homes), 'cu130')).toEqual({
      taken: undefined,
      duplicates: [],
    });
  });

  it('never moves nor sends away a build another copy uses, and takes one of those only where it stands', async () => {
    const homes = {
      'R/comfy-a': { at: 3, build: build() },
      'R/comfy-a-2': { at: 2, build: build() },
      'R/engines/comfy-a': { at: 1, build: build() },
    };
    const kept = ['R/comfy-a', 'R/engines/comfy-a'];
    expect(await findReusableBuilds(sources(homes, { kept }), 'cu130')).toEqual({
      taken: 'R/comfy-a-2',
      duplicates: [],
    });
    expect(
      await findReusableBuilds(sources(homes, { kept: [...kept, 'R/comfy-a-2'] }), 'cu130'),
    ).toEqual({ taken: 'R/engines/comfy-a', duplicates: [] });
  });
});
