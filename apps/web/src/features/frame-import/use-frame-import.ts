import { w } from '../../shared/i18n/index.ts';
import { useQueryClient } from '@tanstack/vue-query';
import { computed, ref } from 'vue';

import { packCalls } from '@onart/contracts';

import { applyFrameChanges } from '../../entities/frame/index.ts';
import { inTrash, useProjectScope } from '../../entities/project/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { importRefusalReason, pastedFile, prefilter, refinedMiss } from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { importToast } from './toast-text.ts';

import type { StudioClient, StudioQueries } from '../../shared/api/index.ts';
import type { ActFlip, ImportMiss, MissedFile } from '../../shared/lib/index.ts';
import type { FrameId, ProjectId, ThreadId } from '@onart/contracts';
import type { QueryClient } from '@tanstack/vue-query';
import type { Ref } from 'vue';

/** Where the files came from: the file dialog, a drop on the gallery, or Ctrl+V. */
export type ImportHow = 'pick' | 'drop' | 'paste';

/** What an import did, for the gallery to scroll to or select: the frames it added and the ones that were there already. */
export interface ImportOutcome {
  added: FrameId[];
  existing: FrameId[];
}

/** Per studio: the queue (calls run one at a time) and how many imports are on their way. */
interface ImportQueue {
  tail: Promise<unknown>;
  pending: Ref<number>;
}
const queues = new WeakMap<QueryClient, ImportQueue>();

/** The queue of `queryClient`, made the first time it is asked for. */
function queueOf(queryClient: QueryClient): ImportQueue {
  let queue = queues.get(queryClient);
  if (queue === undefined) {
    queue = { tail: Promise.resolve(), pending: ref(0) };
    queues.set(queryClient, queue);
  }
  return queue;
}

/** Where an import goes: the project, and its thread when the page knows one (else the server takes `main`). */
interface Target {
  projectId: ProjectId;
  threadId: ThreadId | null;
}

/** A pasted picture is named by the page (`paste-YYYYMMDD-HHmmss.png`); the browser calls every one `image.png`. */
function named(file: File, how: ImportHow): File {
  return how === 'paste' ? pastedFile(file) : file;
}

/**
 * Sends the files to `frames.import`, one call after the other, and merges what came back. A call that fails
 * counts its files as missed (`failed`); earlier calls stay.
 */
async function sendAll(
  client: StudioClient,
  target: Target,
  files: readonly File[],
): Promise<ImportOutcome & { missed: MissedFile[] }> {
  const outcome: ImportOutcome & { missed: MissedFile[] } = { added: [], existing: [], missed: [] };
  const byName = new Map(files.map((file) => [file.name, file]));
  for (const call of packCalls(files)) {
    try {
      const result = await client.frames.import({
        projectId: target.projectId,
        ...(target.threadId === null ? {} : { threadId: target.threadId }),
        files: call,
      });
      for (const item of result.items) {
        if (item.kind === 'added') {
          outcome.added.push(item.frame.id);
        } else if (item.kind === 'existing') {
          outcome.existing.push(item.frame.id);
        } else {
          const file = byName.get(item.name);
          outcome.missed.push({
            name: item.name,
            reason: file === undefined ? item.reason : await refinedMiss(file, item.reason),
          });
        }
      }
    } catch (error) {
      // a body over the server's limit is the typed `too-large`; anything else is a failed call
      const reason: ImportMiss = importRefusalReason(error) ?? 'failed';
      outcome.missed.push(...call.map((file) => ({ name: file.name, reason })));
    }
  }
  return outcome;
}

/**
 * The two sides of an import's row: «Скасувати» sends the frames it added to the trash and the redo brings them back (a flip
 * rethrows a refusal for the history to tell). The lists follow the answers.
 */
function importFlips(
  client: StudioClient,
  queryClient: QueryClient,
  orpc: StudioQueries,
  ids: readonly FrameId[],
): { undo: ActFlip; redo: ActFlip; frames: readonly FrameId[] } {
  return {
    frames: ids,
    undo: async () => {
      applyFrameChanges(queryClient, orpc, (await client.frames.trash({ ids: [...ids] })).items);
    },
    redo: async () => {
      applyFrameChanges(queryClient, orpc, (await client.frames.restore({ ids: [...ids] })).items);
    },
  };
}

/**
 * Own pictures into the open project: the gallery's add door, a drop on
 * the gallery and Ctrl+V all end in `importFiles`. A file the server would refuse by type or size is not sent
 * (`prefilter`); the rest go in calls of at most 20 files and 200 MiB, **one call at a time** per studio (a second
 * drop or paste waits behind the first), and the whole event ends in one toast with «Скасувати» (the added frames to
 * the trash). `importFiles` answers which frames were added and which already were there, so the gallery can scroll to
 * them or select them. No project in view (the favourites view, the trash) is the toast «Спершу оберіть колекцію». `busy`
 * is true while any import runs, for the add door. Call it in `setup`.
 */
export function useFrameImport() {
  const { client, orpc } = useStudioApi();
  const queryClient = useQueryClient();
  const scope = useProjectScope();
  const queue = queueOf(queryClient);

  const none = (): ImportOutcome => ({ added: [], existing: [] });

  async function run(
    files: readonly File[],
    how: ImportHow,
    target: Target,
  ): Promise<ImportOutcome> {
    const { send, refused } = prefilter(files.map((file) => named(file, how)));
    const sent =
      send.length === 0
        ? { ...none(), missed: [] as MissedFile[] }
        : await sendAll(client, target, send);
    const missed = [...refused, ...sent.missed];
    const toast = importToast({
      added: sent.added.length,
      existing: sent.existing.length,
      refused: missed,
    });
    if (toast !== null) {
      showToast(
        toast.undo
          ? { text: toast.text, ...importFlips(client, queryClient, orpc, sent.added) }
          : { text: toast.text },
      );
    }
    return { added: sent.added, existing: sent.existing };
  }

  function importFiles(files: readonly File[], how: ImportHow): Promise<ImportOutcome> {
    const projectId = scope.projectId.value;
    if (files.length === 0) {
      return Promise.resolve(none());
    }
    if (projectId === null || scope.favorites.value || inTrash(scope)) {
      showToast({ text: w().web.shared.lib.engineWords.noProject });
      return Promise.resolve(none());
    }
    const target: Target = { projectId, threadId: scope.threadId.value };
    queue.pending.value += 1;
    const turn = queue.tail.then(() => run(files, how, target));
    queue.tail = turn.catch(() => undefined);
    return turn.finally(() => {
      queue.pending.value -= 1;
    });
  }

  return { importFiles, busy: computed(() => queue.pending.value > 0) };
}
