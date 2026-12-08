import { useQueryClient } from '@tanstack/vue-query';
import { watch } from 'vue';

import { useStudioApi } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { isNothingToMove, refusalOf } from './refusal.ts';

import type { FolderCalls } from './folder-calls.ts';
import type { FoldersContext } from './folders-context.ts';
import type { FolderKey } from './folders-view.ts';
import type { AnyMoveStatus } from '../../entities/gallery-move/index.ts';

/** The models', engine's and Onart folder's rows: the gallery's own end is told by the app (`app/gallery-watch.ts`), which also holds its undo. */
const OWN_KEYS: readonly FolderKey[] = ['models', 'engine', 'root'];

/**
 * The folder moves' actions, one mechanic for the gallery, the models and the engine: «Перенести» (`gallery.move` for the
 * gallery, `folders.move` for the others), «Почати з порожньої» (`settings.set` and a toast that takes it back), «Повторити»
 * after a broken move, «Зупинити» while the move has not switched the folder in force (`folders.cancel`; the files stay in the old
 * folder and the row returns to rest). A move that the studio refuses as `nothing-to-move` switches the folder at once, as a folder
 * with nothing in it does. A move that ends well says so in a toast whose «Скасувати» moves the files back. A refusal goes under
 * the row of the folder that asked, but «Перенесення вже триває» is a toast.
 */
export function useFolderMoves(ctx: FoldersContext, calls: FolderCalls) {
  const { client, orpc } = useStudioApi();
  const queryClient = useQueryClient();
  const statusKeyOf = (key: FolderKey) =>
    key === 'gallery'
      ? orpc.gallery.status.key({ type: 'query' })
      : orpc.folders.status.key({ type: 'query' });

  // the queue filled up under a choice that had the focus on «Перенести»: the focus moves to the button that still works
  watch(
    ctx.busy,
    () => {
      const active = document.activeElement;
      if (ctx.choice.value !== null && active instanceof HTMLButtonElement && active.disabled) {
        void calls.focusChoice();
      }
    },
    { flush: 'post' },
  );

  /** Starts the move of a folder; the refusal (if any) goes under its row, or in a toast when it is the studio's state. */
  async function startMove(key: FolderKey, input: { from?: string; to: string }): Promise<void> {
    try {
      const writes = (): number =>
        queryClient.getQueryState(statusKeyOf(key))?.dataUpdateCount ?? 0;
      const before = writes();
      const answer: AnyMoveStatus =
        key === 'gallery'
          ? await client.gallery.move(input)
          : await client.folders.move({ kind: key, ...input });
      // an event that wrote the status while the call ran is newer than the answer (a move that failed at once
      // is `failed` by then): only an answer that nothing overtook is written
      if (writes() === before) {
        queryClient.setQueryData(statusKeyOf(key), answer);
      }
      ctx.refusals[key] = null;
    } catch (error) {
      if (isNothingToMove(error)) {
        // nothing of ours lies in the old folder: there is nothing to carry, the new one is in force at once
        await calls.setPath(key, input.to);
        return;
      }
      const refusal = refusalOf(error, input.to);
      if (refusal.toast === true) {
        showToast({ text: refusal.text });
      } else {
        ctx.refusals[key] = refusal.text;
      }
      calls.refetchFor(refusal);
    }
  }

  /** «Перенести»: what lies in the folder in force moves to the typed folder. */
  async function moveHere(): Promise<void> {
    const waiting = ctx.choice.value;
    if (waiting === null) {
      return;
    }
    ctx.choice.value = null;
    await startMove(waiting.key, { to: waiting.to });
  }

  /** «Почати з порожньої»: only the setting changes, the old files stay where they are; the toast takes it back. */
  async function onlyNew(): Promise<void> {
    const waiting = ctx.choice.value;
    if (waiting === null) {
      return;
    }
    ctx.choice.value = null;
    await calls.setPath(waiting.key, waiting.to);
    await calls.focusField(waiting.key);
  }

  /** «Повторити» after a broken move: the same `from` and `to`. */
  async function retry(key: FolderKey): Promise<void> {
    const now = ctx.moveOf(key);
    if (now.state === 'failed') {
      await startMove(key, { from: now.from, to: now.to });
    }
  }

  /** «Зупинити» on a running move: stops it before the folder in force switches; the files stay in the old folder and the row returns to rest. */
  async function cancel(key: FolderKey): Promise<void> {
    try {
      await client.folders.cancel();
    } catch (error) {
      ctx.refusals[key] = refusalOf(error, '').text;
    }
  }

  watchMoveEnds(ctx, startMove);

  return { moveHere, onlyNew, retry, cancel };
}

/** The end of a move of the models or engine folder: the new path stands at rest and the toast holds the way back. */
function watchMoveEnds(
  ctx: FoldersContext,
  startMove: (key: FolderKey, input: { from?: string; to: string }) => Promise<void>,
): void {
  for (const key of OWN_KEYS) {
    watch(
      () => ctx.moveOf(key),
      (now, before) => {
        if (before.state === 'moving' && now.state === 'done') {
          const back = { from: now.to, to: now.from };
          showToast({
            text: w().common.folderChanged,
            action: { label: w().common.undo, run: () => void startMove(key, back) },
          });
        }
      },
    );
  }
}
