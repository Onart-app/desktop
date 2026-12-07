import { useQueryClient } from '@tanstack/vue-query';
import { computed, onBeforeUnmount } from 'vue';

import { useStudioApi } from '../../shared/api/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import {
  deletedText,
  brokenNote,
  keptNote,
  keptOfRefusal,
  mergeKept,
  refusedToast,
  withKept,
} from './delete-words.ts';
import { deleteCall, refreshInstalled } from './delete-calls.ts';
import { useDeleteRows } from './delete-rows.ts';
import { useForGoodAsk, useSharedAsk } from './delete-asks.ts';
import { makeDeleteEach } from './delete-each.ts';
import { makeRemoveFile } from './remove-file.ts';
import { makeRevealFile } from './reveal-file.ts';
import { useDeleteBlock } from './use-delete-block.ts';
import { useKeptNote } from './kept-note.ts';

import type { DeleteOptions } from './delete-each.ts';
import type { DeleteKind, KeptNote } from './delete-words.ts';
import type { Deleted } from '@onart/contracts';

/**
 * «Видалити» of the three catalogs: `block` says why a model's button is disabled
 * (a queued or running job uses it: «Іде генерація»; a file of it is on the download chain: «Завантажується»; the helper's active model: «Модель асистента»), `remove` deletes at once and the toast
 * «Модель видалено» / «LoRA видалено» [Скасувати] brings the files back from the studio's holding folder; what stayed because another model
 * needs it goes to `note`, which the card's or the section's fact line says once. `remove` takes the ids of one model (a card's head; with `file` it is one file of «Файли»: «Файл видалено») or of
 * several files of one repo (every installed quant of a Hugging Face card): one toast, one undo for all of them. `reveal` shows a file in its folder (the PC's). Views follow the studio's
 * `installed` events, so nothing is refetched here. The section's root passes `section`: the note ends when the section is left.
 */
export function useModelDelete(options: { section?: boolean } = {}) {
  if (options.section === true) {
    onBeforeUnmount(() => {
      useKeptNote().note = null;
    });
  }
  const { client, orpc } = useStudioApi();
  const queryClient = useQueryClient();
  const kept = useKeptNote();

  const block = useDeleteBlock();
  const { deleteToast } = useDeleteRows();
  const forGoodAsk = useForGoodAsk();
  const sharedAsk = useSharedAsk();

  /** Whether the delete of `id` may go on: a file other models need (`usedBy`) is asked once, naming them. */
  const agreed = async (id: string, usedBy: readonly string[]): Promise<boolean> =>
    usedBy.length === 0 ||
    (await sharedAsk.ask({ name: id.split('/').pop() ?? id, models: usedBy }));

  const deleteEach = makeDeleteEach({ client, queryClient, orpc, ask: forGoodAsk });

  /**
   * Deletes `ids` (one model, or the installed files of one repo); true when something went. A refusal is a toast in the user's words. `usedBy` names the
   * other installed models that need the one file (`options.file`): the delete asks once, naming them, and goes forced when he says yes.
   */
  async function remove(
    kind: DeleteKind,
    ids: readonly string[],
    options: DeleteOptions = {},
  ): Promise<boolean> {
    kept.note = null;
    if (!(await agreed(ids[0] ?? '', options.usedBy ?? []))) {
      return false;
    }
    const { done, goods, failure } = await deleteEach(kind, ids, options);
    if (failure !== null) {
      kept.note = keptNote(keptOfRefusal(failure.error));
      showToast(refusedToast(failure.error, kind === 'model' ? kept.note : null));
    }
    if (done.length === 0) {
      return false;
    }
    kept.note = noteAfter(done, options.vision === true) ?? kept.note;
    const gone = ids.slice(0, done.length);
    deleteToast(
      kind,
      withKept(
        deletedText(options.file === true ? 'file' : kind, [
          ...new Set(done.flatMap((one) => one.profiles)),
        ]),
        kind === 'model' ? kept.note : null,
      ),
      done.map((one) => one.holdId),
      async (holds) => {
        // a retry after a failure midway goes on with the files not deleted yet: `holds` keeps the ones that were
        for (const id of gone.slice(holds.length)) {
          const word = { vision: options.vision === true, forGood: goods.has(id) };
          holds.push((await deleteCall(client, kind, id, word)).holdId);
          refreshInstalled(queryClient, orpc, kind);
        }
      },
    );
    return true;
  }

  return {
    block,
    remove,
    /** One file of «Файли» (`remove-file.ts`): the same toast and undo, the one ask for a shared file and the one for a file of his the Recycle Bin cannot hold. */
    removeFile: makeRemoveFile({ client, kept, deleteToast, ask: forGoodAsk, shared: sharedAsk }),
    /** «Показати в теці» of one file of any catalog (`reveal-file.ts`). */
    reveal: makeRevealFile(client),
    /** The ask of a file of his the Recycle Bin cannot hold: the page that offers a file's delete draws it (`c-delete-asks`). */
    forGoodAsk,
    /** The ask of a file other models need, naming them (`c-delete-asks`). */
    sharedAsk,
    /** What stayed because another model needs it, or null. */
    note: computed(() => kept.note),
  };
}

/** What stayed after a delete (`done`), else what it broke: the quants left without vision (`vision`) or the models left without a shared file. */
const noteAfter = (done: readonly Deleted[], vision: boolean): KeptNote | null =>
  keptNote(mergeKept(done)) ??
  brokenNote(
    done.flatMap((one) => one.broken),
    vision ? 'vision' : 'file',
  );

/**
 * Why one «Видалити» of several files (a repo's status row, a card's menu) cannot work now: the first reason any of `names` has (`deletion.block`),
 * or null when every one can go. `activeLlm` is the helper's active model, for `llm`.
 */
export function blockOf(
  deletion: Pick<ReturnType<typeof useModelDelete>, 'block'>,
  kind: DeleteKind,
  names: Iterable<string>,
  activeLlm?: string,
): string | null {
  for (const name of names) {
    const reason = deletion.block(kind, name, activeLlm);
    if (reason !== null) {
      return reason;
    }
  }
  return null;
}

/**
 * «Видалити» of a repo's page: `rights` (`blocked`, `removable`) is what the page's status row asks (`useHubStatusRow`) over the files of `here` (path → name):
 * every file that is here goes, whoever placed it. Call it in `setup`.
 */
export function useRepoDelete(
  deletion: Pick<ReturnType<typeof useModelDelete>, 'block'>,
  kind: DeleteKind,
  files: {
    here: () => ReadonlyMap<string, string>;
    activeLlm?: () => string | undefined;
  },
) {
  const { here, activeLlm } = files;
  return {
    rights: {
      blocked: (): string | null => blockOf(deletion, kind, here().values(), activeLlm?.()),
      removable: (): boolean => here().size > 0,
    },
  };
}

/**
 * «Видалити» in a file's row on a repo's page: deletes the file at `path` of `here` (the repo's files on this PC, path → name, `filesHere`) through `deletion.remove` as one file («Файл видалено»);
 * nothing when it is not there.
 */
export async function removeAt(
  deletion: Pick<ReturnType<typeof useModelDelete>, 'remove'>,
  kind: DeleteKind,
  here: ReadonlyMap<string, string>,
  path: string,
): Promise<boolean> {
  const name = here.get(path);
  return name !== undefined && (await deletion.remove(kind, [name], { file: true }));
}

/**
 * «Видалити» of a vision file in a line of the «Асистент» page: the file at `path` of `here` goes alone, whatever quant pairs it (`llm.deleteFile`, forced); `usedBy`, the quants
 * that pair it, are asked once and named in the page's note after, and «Скасувати» brings the file back.
 */
export async function removeVision(
  deletion: Pick<ReturnType<typeof useModelDelete>, 'remove'>,
  here: ReadonlyMap<string, string>,
  path: string,
  usedBy?: readonly string[],
): Promise<boolean> {
  const name = here.get(path);
  return (
    name !== undefined &&
    (await deletion.remove('llm', [name], {
      file: true,
      vision: true,
      ...(usedBy === undefined ? {} : { usedBy }),
    }))
  );
}
