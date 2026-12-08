import { DEFAULT_TORCH_BUILD } from '@onart/contracts';

import { diskStatus } from '../domain/environment-status.ts';

import type { InstalledEnvironment, ShippedEnvironment } from '../domain/environment-status.ts';
import type { TorchBuild } from '@onart/contracts';

/** What {@link findReusableBuilds} reads. */
export interface AdoptionSources {
  /** The engine builds an install may take instead of building: those in the folder builds go to and in the older places, never the one in use. */
  readonly siblings: () => Promise<readonly string[]>;
  /** The install record of the engine at a home; undefined when none stands there. */
  readonly read: (home: string) => Promise<InstalledEnvironment | undefined>;
  /** What the app pins for a torch build. */
  readonly shipped: (build: TorchBuild) => Promise<ShippedEnvironment | undefined>;
  /** When the build's install record was written (epoch ms): the newer record is the newer build. */
  readonly recordedAt: (home: string) => Promise<number>;
  /** Whether the build stands in the folder builds go to, so taking it moves nothing. */
  readonly inPlace: (home: string) => boolean;
  /** Whether another copy of Onart uses the build: it is never moved and never sent away. */
  readonly kept: (home: string) => boolean;
}

/** The builds an install finds already made: the one it takes, and the others of the same identity it sends away. */
export interface ReusableBuilds {
  /** The newest complete build that already is what the app pins for the torch build; undefined when none is: the install builds. */
  readonly taken: string | undefined;
  /** The other complete builds of that identity, none another copy of Onart uses: copies that only take room. */
  readonly duplicates: readonly string[];
}

/** Whether the build at `home` is complete and is exactly what the app pins for `build` (same ComfyUI commit, lock, packs, torch build). */
const isPinned = async (
  sources: AdoptionSources,
  home: string,
  build: TorchBuild,
): Promise<boolean> => {
  const installed = await sources.read(home);
  if (installed === undefined || (installed.build ?? DEFAULT_TORCH_BUILD) !== build) {
    return false;
  }
  const shipped = await sources.shipped(build);
  return shipped !== undefined && diskStatus(installed, shipped).state === 'installed';
};

/**
 * The finished builds an install takes instead of building again: of the siblings whose install record reads `installed` against the
 * pin and holds the torch build `build`, the newest one that may be taken (one in place, or one no other copy of Onart uses, which
 * then moves) and the other ones of that identity no other copy uses. A home with no record (a build still being made) is never one.
 */
export const findReusableBuilds = async (
  sources: AdoptionSources,
  build: TorchBuild,
): Promise<ReusableBuilds> => {
  const pinned: { home: string; at: number }[] = [];
  for (const home of await sources.siblings()) {
    if (await isPinned(sources, home, build)) {
      pinned.push({ home, at: await sources.recordedAt(home) });
    }
  }
  const newest = pinned.sort((a, b) => b.at - a.at).map((one) => one.home);
  const taken = newest.find((home) => sources.inPlace(home) || !sources.kept(home));
  return {
    taken,
    duplicates: newest.filter((home) => home !== taken && !sources.kept(home)),
  };
};
