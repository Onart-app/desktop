import { DEFAULT_TORCH_BUILD } from '@onart/contracts';

import { diskStatus } from '../domain/environment-status.ts';

import type { InstalledEnvironment, ShippedEnvironment } from '../domain/environment-status.ts';
import type { TorchBuild } from '@onart/contracts';

/** What {@link findAdoptableBuild} reads. */
export interface AdoptionSources {
  /** The engine homes beside the one in use, in the engines' root two copies of Onart may share. */
  readonly siblings: () => Promise<readonly string[]>;
  /** The install record of the engine at a home; undefined when none stands there. */
  readonly read: (home: string) => Promise<InstalledEnvironment | undefined>;
  /** What the app pins for a torch build. */
  readonly shipped: (build: TorchBuild) => Promise<ShippedEnvironment | undefined>;
}

/**
 * A finished build beside the one in use that already is what the app pins, so a sync needs no new build: the first sibling whose
 * install record reads `installed` against the pin (same ComfyUI commit, lock and packs) and holds the torch build `build` the
 * sync keeps. A home with no record (a build still being made) is never one. Undefined when none fits: then the sync builds aside.
 */
export const findAdoptableBuild = async (
  sources: AdoptionSources,
  build: TorchBuild,
): Promise<string | undefined> => {
  for (const home of await sources.siblings()) {
    const installed = await sources.read(home);
    if (installed === undefined || (installed.build ?? DEFAULT_TORCH_BUILD) !== build) {
      continue;
    }
    const shipped = await sources.shipped(build);
    if (shipped !== undefined && diskStatus(installed, shipped).state === 'installed') {
      return home;
    }
  }
  return undefined;
};
