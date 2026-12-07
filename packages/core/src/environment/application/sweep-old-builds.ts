import { AppError } from '@onart/contracts';

import { placeKey } from '../../storage/index.ts';

import type { RemoveBuild } from './remove-build.ts';
import type { PlaceList } from '../../storage/index.ts';

/** One build the sweep did not take whole. */
export interface SweptBuild {
  readonly path: string;
  /** Files of his that stayed in it; none when it was refused or failed. */
  readonly kept: { readonly files: number; readonly bytes: number };
}

/** What a sweep of the old builds did. */
export interface BuildSweepReport {
  /** The builds removed, with what of his stayed in each. */
  readonly removed: readonly SweptBuild[];
  /** The builds the removal act refused at the moment (in use, updating): left for the next sweep. */
  readonly refused: readonly string[];
  /** The builds whose removal failed: left for the next sweep. */
  readonly failed: readonly { readonly path: string; readonly error: unknown }[];
}

/**
 * Removes every old engine build the studio made, in state `free`, each through the removal act and never around it: the act reads
 * the places again and refuses a build in use, one being made, or one it did not make. Builds in any other state are not offered to
 * the act at all. A build the act refuses or that fails does not stop the others.
 */
export const sweepOldBuilds = async (
  places: PlaceList,
  removeBuild: RemoveBuild,
): Promise<BuildSweepReport> => {
  const removed: SweptBuild[] = [];
  const refused: string[] = [];
  const failed: { path: string; error: unknown }[] = [];
  const free = (await places()).filter(
    (spec) => spec.kind === 'engine' && !spec.readOnly && spec.build?.state === 'free',
  );
  for (const spec of free) {
    try {
      const { kept } = await removeBuild(placeKey(spec.kind, spec.path));
      removed.push({ path: spec.path, kept });
    } catch (error) {
      if (error instanceof AppError && error.code === 'CONFLICT') {
        refused.push(spec.path);
      } else {
        failed.push({ path: spec.path, error });
      }
    }
  }
  return { removed, refused, failed };
};
