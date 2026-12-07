import { useQuery } from '@tanstack/vue-query';
import { computed, reactive, ref } from 'vue';

import { queueBusy } from '../../entities/environment/index.ts';
import { useFolderRoom } from '../../entities/gallery-move/index.ts';
import { useFoldersStatus, useSettings } from '../../entities/settings/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { tidyPath } from '../../shared/lib/index.ts';
import { useFolderCalls } from './folder-calls.ts';
import { useFolderEdits } from './folder-edits.ts';
import { useFolderMoves } from './folder-move.ts';
import { folderRoom, restFacts, rootRoom } from './folder-room.ts';
import { byKey, followFolders, placeBelow, rootIn } from './folder-state.ts';
import { notesOf } from './folders-view.ts';
import { useMoveStates } from './move-state.ts';

import type { Choice, FoldersContext } from './folders-context.ts';
import type { FolderKey, Notes } from './folders-view.ts';

/**
 * The state and actions of the «Теки» section: a draft and a refusal per folder, the one pending choice,
 * and the calls (`folder-edits.ts`, `folder-move.ts`). Every commit is ONE `settings.set` with only the key that
 * changed; the view follows `settings.changed` (`app/event-cache.ts`) and the moves' events, never the answers. `root` is
 * the section's element, for moving focus.
 */
export function useFolders(root: () => HTMLElement | null) {
  const { orpc } = useStudioApi();
  const settings = useSettings();
  const system = useQuery(orpc.system.status.queryOptions());

  const drafts = reactive(byKey(''));
  const refusals = reactive<Record<FolderKey, string | null>>(byKey(null));
  const choice = ref<Choice | null>(null);
  // what the move ask shows beside its answers: asked only while the ask is open
  const room = useFolderRoom(() =>
    choice.value === null ? null : { kind: choice.value.key, to: choice.value.to },
  );
  // what each row says at rest: the weight of its folder and the room on its drive
  const atRest = useFoldersStatus();
  const moveOf = useMoveStates();
  const inForce = (key: FolderKey): string => {
    const paths = settings.data.value?.pathsInForce;
    // the Onart folder is no setting: it is the folder that holds the models folder and the engines in force, when one does
    const found = key === 'root' ? rootIn(paths) : paths?.[key];
    return found === undefined ? '' : tidyPath(found);
  };
  const ctx: FoldersContext = {
    drafts,
    refusals,
    choice,
    // «Рушій» names the engines' root: what is stored is ComfyUI's home inside it, so a stored engine folder reads as the root in force;
    // the Onart folder is stored nowhere, it reads as the one in force
    configured: (key) => {
      if (key === 'root') {
        return inForce(key);
      }
      const stored = settings.data.value?.paths[key] ?? '';
      return key === 'engine' && stored !== '' ? inForce(key) : stored;
    },
    placeRoot: (to) => placeBelow(settings.data.value?.pathsInForce, to),
    inForce,
    moveOf,
    movingOf: (key) => moveOf(key).state === 'moving',
    busy: computed(() =>
      system.data.value === undefined ? false : queueBusy(system.data.value.queue),
    ),
    root,
  };

  followFolders(ctx);

  const calls = useFolderCalls(ctx);
  const edits = useFolderEdits(ctx, calls);
  const moves = useFolderMoves(ctx, calls);

  const notes = (key: FolderKey): Notes =>
    notesOf({
      room: folderRoom(room.data.value),
      rest: restFacts(key === 'root' ? rootRoom(atRest.data.value) : atRest.data.value?.[key]),
      refusal: refusals[key],
      choice: choice.value?.key === key ? choice.value : null,
      busy: ctx.busy.value,
      move: moveOf(key),
    });

  return {
    settings,
    /** The models and the engines lie in one folder: the Onart folder's row stands for theirs. */
    rooted: computed(() => inForce('root') !== ''),
    movingOf: ctx.movingOf,
    drafts,
    notes,
    inForce: ctx.inForce,
    configured: ctx.configured,
    ...edits,
    ...moves,
  };
}
