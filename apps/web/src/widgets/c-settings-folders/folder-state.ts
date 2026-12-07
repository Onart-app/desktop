import { placeInRoot, rootOfFolders } from '@onart/contracts';
import { watch } from 'vue';

import { FOLDER_KEYS } from './folders-view.ts';

import type { FoldersContext } from './folders-context.ts';
import type { FolderKey } from './folders-view.ts';
import type { AnyMoveStatus } from '../../entities/gallery-move/index.ts';
import type { PathsInForce } from '@onart/contracts';

/** A value for every folder of the section, all the same to begin with. */
export const byKey = <T>(value: T): Record<FolderKey, T> => ({
  gallery: value,
  models: value,
  engine: value,
  root: value,
});

/** The Onart folder in force: the folder that holds both the models folder and the engines, or undefined while none does. */
export const rootIn = (paths: PathsInForce | undefined): string | undefined =>
  paths?.models === undefined ? undefined : rootOfFolders(paths.models, paths.engine);

/**
 * Where the models folder and the engines' root stand when the Onart folder is `to`, each in the place it has below the one in
 * force; undefined while they lie in no common folder.
 */
export function placeBelow(
  paths: PathsInForce | undefined,
  to: string,
): { models: string; engine: string } | undefined {
  const root = rootIn(paths);
  if (paths?.models === undefined || root === undefined) {
    return undefined;
  }
  const models = placeInRoot(root, paths.models, to);
  const engine = placeInRoot(root, paths.engine, to);
  return models === undefined || engine === undefined ? undefined : { models, engine };
}

/**
 * Keeps each draft on its folder: the stored one (the first arrival, a change made anywhere, the answer of this page's own commit), and,
 * while a folder moves, where it is going (also for a page opened in the middle of a move).
 */
export function followFolders(ctx: FoldersContext): void {
  for (const key of FOLDER_KEYS) {
    watch(
      () => ctx.configured(key),
      (stored) => {
        ctx.drafts[key] = stored;
        ctx.refusals[key] = null;
      },
      { immediate: true },
    );
    watch(
      (): AnyMoveStatus => ctx.moveOf(key),
      (now) => {
        if (now.state === 'moving') {
          ctx.drafts[key] = now.to;
        }
      },
      { immediate: true },
    );
  }
}
