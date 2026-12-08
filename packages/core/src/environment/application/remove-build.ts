import { AppError } from '@onart/contracts';

import { placeKey } from '../../storage/index.ts';
import { conflictRefusal } from '../../system/index.ts';

import type { PlaceList, StorageCount } from '../../storage/index.ts';
import type { BuildRemoveRefusal, StorageBuildRemoved } from '@onart/contracts';

/** What stayed in a build after it was removed: the files he added there. */
export interface BuildLeft {
  readonly files: number;
  readonly bytes: number;
}

/**
 * The removal of an engine build folder: the server picks the engine's own way by the folder and answers what stayed there (his own
 * files); `undefined`: not a build the studio made, nothing was deleted.
 */
export type BuildRemover = (folder: string) => Promise<BuildLeft | undefined>;

/** What {@link makeRemoveBuild} needs. */
export interface RemoveBuildDeps {
  /** The places, listed afresh at each call: the build in force and the running work are read at the act, never from the last count. */
  readonly places: PlaceList;
  readonly remover: BuildRemover;
  readonly count: Pick<StorageCount, 'places' | 'recount'>;
}

/** Removes an engine build, or the install's cache folder that states itself like one, by the key of its row (`storage.removeBuild`). */
export type RemoveBuild = (key: string) => Promise<StorageBuildRemoved>;

/** Why a build in each state is not removed. */
const REFUSED: Readonly<Record<'in-use' | 'updating' | 'foreign', BuildRemoveRefusal>> = {
  'in-use': 'in-use',
  updating: 'busy',
  foreign: 'not-ours',
};

const REFUSAL_TEXT: Readonly<Record<BuildRemoveRefusal, string>> = {
  'in-use': 'the engine build in force cannot be removed',
  busy: 'a build is being made, or an install, update or sync runs: wait for it to end',
  'not-ours': 'this folder is not a build the studio made',
};

/**
 * Builds the removal of an old engine build. It reads the places again at the act and removes only a build the studio made that is
 * not in force and while nothing installs, updates or syncs, each by its engine's own removal (the remover). The engines are counted again in the background
 * after it. Nothing is ever removed on a refusal.
 * @throws {AppError} `NOT_FOUND` for a key no engine build holds; `CONFLICT` (`details.reason`: `in-use`, `busy`, `not-ours`)
 */
export const makeRemoveBuild =
  (deps: RemoveBuildDeps): RemoveBuild =>
  async (key) => {
    const spec = (await deps.places()).find(
      (one) => one.build !== undefined && placeKey(one.kind, one.path) === key,
    );
    if (spec === undefined) {
      throw new AppError('NOT_FOUND', 'no engine build has this key');
    }
    const state = spec.readOnly ? 'foreign' : (spec.build?.state ?? 'foreign');
    if (state !== 'free') {
      const reason = REFUSED[state];
      throw conflictRefusal(reason, REFUSAL_TEXT[reason]);
    }
    const before = deps.count.places().find((place) => place.key === key)?.bytes ?? 0;
    const left = await deps.remover(spec.path);
    if (left === undefined) {
      throw conflictRefusal('not-ours', REFUSAL_TEXT['not-ours']);
    }
    void deps.count.recount([spec.kind]); // never rejects; the answer does not wait for the walk
    return { freedBytes: Math.max(0, before - left.bytes), kept: left };
  };
