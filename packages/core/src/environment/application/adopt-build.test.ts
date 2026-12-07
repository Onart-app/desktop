import { describe, expect, it } from 'vitest';

import { findAdoptableBuild } from './adopt-build.ts';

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

const sources = (homes: Record<string, InstalledEnvironment | undefined>) => ({
  siblings: () => Promise.resolve(Object.keys(homes)),
  read: (home: string) => Promise.resolve(homes[home]),
  shipped: () => Promise.resolve<ShippedEnvironment | undefined>(PIN),
});

describe('findAdoptableBuild', () => {
  it('adopts a finished sibling that reads installed for the pin, with no install', async () => {
    const found = await findAdoptableBuild(
      sources({ 'R/comfy-old': build({ commit: 'zzz' }), 'R/comfy-v0.40.0': build() }),
      'cu130',
    );
    expect(found).toBe('R/comfy-v0.40.0');
  });

  it('adopts none when no sibling matches the pin, has a record, or holds the torch build the sync keeps', async () => {
    const homes = {
      'R/behind': build({ lock: 'old' }),
      'R/unfinished': undefined,
      'R/other-torch': build({ build: 'cpu' }),
    };
    expect(await findAdoptableBuild(sources(homes), 'cu130')).toBeUndefined();
  });
});
