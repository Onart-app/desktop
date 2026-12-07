import { showToast } from '../../shared/ui/index.ts';
import {
  brokenNote,
  deletedText,
  keptNote,
  keptOfRefusal,
  refusedToast,
  withKept,
} from './delete-words.ts';
import { recycleRefusal } from './delete-asks.ts';

import type { StudioClient } from '../../shared/api/index.ts';
import type { useForGoodAsk, useSharedAsk } from './delete-asks.ts';
import type { useDeleteRows } from './delete-rows.ts';
import type { useKeptNote } from './kept-note.ts';
import type { Deleted } from '@onart/contracts';

/** What {@link makeRemoveFile} acts through: the studio, the kept-files line, the delete toast and the two asks. */
export interface RemoveFileDeps {
  client: StudioClient;
  kept: ReturnType<typeof useKeptNote>;
  deleteToast: ReturnType<typeof useDeleteRows>['deleteToast'];
  ask: ReturnType<typeof useForGoodAsk>;
  shared: ReturnType<typeof useSharedAsk>;
}

/**
 * The studio's `models.deleteFile` for one file in the row of `model`'s «Файли» (`path` is under `root`): the same toast, hold
 * and undo as every delete. A file other installed models need (`usedBy`: their labels) is asked once, naming them («Видалити спільний файл?»):
 * «Скасувати» moves nothing, «Видалити» sends the delete with `force` and the toast names what it broke. A file of his that the Recycle Bin cannot
 * hold is asked once («Видалити назавжди?»): «Скасувати» moves nothing and says nothing, «Видалити» sends the same delete with `forGood`,
 * and the toast and its undo are the usual ones. True when something went.
 */
export function makeRemoveFile({ client, kept, deleteToast, ask, shared }: RemoveFileDeps) {
  const call = (
    model: string,
    root: string,
    path: string,
    word: { force: boolean; forGood: boolean },
  ) =>
    client.models.deleteFile({
      model,
      root,
      path,
      ...(word.force ? { force: true } : {}),
      ...(word.forGood ? { forGood: true as const } : {}),
    });

  return async (
    model: string,
    root: string,
    path: string,
    usedBy: readonly string[] = [],
  ): Promise<boolean> => {
    kept.note = null;
    const name = path.split('/').pop() ?? path;
    const force = usedBy.length > 0;
    if (force && !(await shared.ask({ name, models: usedBy }))) {
      return false;
    }
    let forGood = false;
    try {
      let done: Deleted;
      try {
        done = await call(model, root, path, { force, forGood });
      } catch (error) {
        const refused = recycleRefusal(error, name);
        if (refused === null) {
          throw error;
        }
        if (!(await ask.ask(refused))) {
          return false;
        }
        forGood = true;
        done = await call(model, root, path, { force, forGood });
      }
      kept.note = keptNote(done.kept) ?? brokenNote(done.broken, 'file');
      deleteToast(
        'model',
        withKept(deletedText('file', done.profiles), kept.note),
        [done.holdId],
        async (holds) => {
          if (holds.length === 0) {
            holds.push((await call(model, root, path, { force, forGood })).holdId);
          }
        },
      );
      return true;
    } catch (error) {
      kept.note = keptNote(keptOfRefusal(error));
      showToast(refusedToast(error, kept.note));
      return false;
    }
  };
}
