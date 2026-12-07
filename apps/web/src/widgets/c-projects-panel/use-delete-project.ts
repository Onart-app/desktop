import { w } from '../../shared/i18n/index.ts';
import { useQueryClient } from '@tanstack/vue-query';
import { computed, ref } from 'vue';

import { leaveProject, noteRevivedName, projectDeletedKeys } from '../../entities/project/index.ts';
import {
  unreachableIds,
  useForgetOffer,
  useRestoreFrames,
} from '../../features/frame-actions/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import {
  ActRefused,
  chunks,
  conflictLine,
  errorReason,
  holdActs,
  refusalToast,
  projectName,
} from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';

import type { LeaveOptions } from '../../entities/project/index.ts';
import type { FrameId, Project, ProjectContents, ProjectId } from '@onart/contracts';

/**
 * The question of the project's delete for good (`projects.contents`, the studio's own count): the collection and each kind it takes that is
 * not 0, its frames, references and saved texts («Видалити назавжди колекцію «Банер»: 14 кадрів, 2 референси, 3 збережені тексти?»; the trashed
 * frames stay in the trash). A collection that holds nothing is just «Видалити назавжди колекцію «Банер»?»; counts that failed to load say
 * «з усім, що в ній».
 */
export function deleteQuestion(name: string, contents: ProjectContents | null): string {
  const words = w().web.widgets.cProjectsPanel.deleteCollection;
  if (contents === null) {
    return words.unknown(name);
  }
  const taken = [
    [contents.frames, w().web.shared.lib.plural.frame],
    [contents.refs, w().web.shared.lib.plural.reference],
    [contents.texts, w().web.shared.lib.plural.savedText],
  ] as const;
  // a no-break space keeps the number with its noun on a narrow confirm
  const parts = taken
    .filter(([count]) => count > 0)
    .map(([count, word]) => `${String(count)}\u00a0${word(count)}`);
  return parts.length === 0 ? words.empty(name) : words.withCounts(name, parts.join(', '));
}

/** What the delete needs to know about the page: the project in the route, the listed projects and where to go (`leaveProject`). */
type DeleteOptions = LeaveOptions;

/** The toast of a collection that is gone: «Колекцію «Банер» видалено» (one spelling for the delete for good and for an empty one). */
function deletedLine(name: string): string {
  return w().web.widgets.cProjectsPanel.deleteCollection.done(name);
}

/** The toast of a refused delete: the typed `reason` of the studio's refusal, never its English line; a reason it words only answers the press. */
function refusalOf(error: unknown) {
  return refusalToast(
    conflictLine(errorReason(error)),
    w().web.widgets.cProjectsPanel.deleteCollection.failed,
  );
}

/** The words of a flip of the toast's row that the studio refused for a reason the user can act on, else the error as it came. */
function flipRefused(error: unknown): never {
  const words = conflictLine(errorReason(error));
  throw words === undefined ? error : new ActRefused(words);
}

/**
 * The call under both deletes: `run(project, purge)` has the page leave the project when it is the open one (to the first other project of its workspace,
 * so the gallery is not left on one that is going), calls `projects.delete` (to the trash, or for good with `purge`) while `deletingId`
 * makes the row breathe, and refreshes the lists a project's going changes; it answers the ids of the frames that went to the trash.
 */
function useDeleteCall(options: DeleteOptions) {
  const { client, orpc } = useStudioApi();
  const queryClient = useQueryClient();
  const deletingId = ref<ProjectId | null>(null);

  async function refresh(): Promise<void> {
    await Promise.all(
      projectDeletedKeys(orpc).map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    );
  }

  async function run(project: Project, purge: boolean): Promise<readonly FrameId[]> {
    leaveProject(options, project);
    deletingId.value = project.id;
    try {
      const done = await client.projects.delete(
        purge ? { id: project.id, purge: true } : { id: project.id },
      );
      await refresh();
      return done.trashed ?? [];
    } finally {
      deletingId.value = null;
    }
  }

  return { deletingId, run, refresh };
}

/** What the toast of a project in the trash calls: the studio, the frames' restore, the lists' refresh and the delete again. */
interface TrashDeps {
  client: ReturnType<typeof useStudioApi>['client'];
  bringBack: (ids: readonly FrameId[]) => Promise<unknown>;
  refresh: () => Promise<void>;
  again: () => Promise<readonly FrameId[]>;
}

/**
 * The toast «Колекція «X» у кошику» and the two sides of its row. A collection with no frame has nothing in the trash, so it says «Колекцію «X»
 * видалено» (the undo still brings it back). The row keeps one `frames` array for good (a redo replaces its content,
 * so a frame that went with the project and is purged later still kills the row). The undo brings the project back once and then the
 * frames chunk by chunk, dropping each chunk from what is left when it answers: an undo that failed half-way and is pressed again
 * finishes the rest and never asks for the project a second time.
 */
function trashToast(project: Project, went: readonly FrameId[], deps: TrashDeps) {
  const frames: FrameId[] = [...went];
  let revived = false;
  let left: readonly FrameId[] = frames;
  return {
    text:
      went.length === 0
        ? deletedLine(projectName(project))
        : w().web.widgets.cProjectsPanel.deleteCollection.inTrash(projectName(project)),
    detail: projectName(project),
    frames,
    undo: async () => {
      try {
        if (!revived) {
          noteRevivedName(project.name, await deps.client.projects.undelete({ id: project.id }));
          revived = true;
        }
        // the studio names each card by its main, so a chunk never splits a card
        for (const part of chunks(left)) {
          await deps.bringBack(part);
          left = left.slice(part.length);
        }
      } catch (error) {
        flipRefused(error);
      } finally {
        // the end of the undo, whatever came of it: the trash's count and the lists are read again from the studio
        await deps.refresh();
      }
    },
    redo: async () => {
      try {
        const again = await deps.again();
        frames.splice(0, frames.length, ...again);
        revived = false;
        left = frames;
      } catch (error) {
        flipRefused(error);
      }
    },
  };
}

/**
 * The two ways to delete a project. `trash(project)` is the plain act: `projects.delete` sends it to the trash at
 * once, and a toast «Колекція «X» у кошику» offers «Скасувати» (`projects.undelete`, then the frames it took come back by `frames.restore`;
 * the row's redo deletes it again). It is a row of the history by itself and its `frames` kill it when they are deleted for good.
 * `ask(project)` is the act for good (Shift+Del, Shift+click): it reads what the delete takes (`projects.contents`: the frames, references
 * and saved texts; the trashed frames stay in the trash) and opens the dialog; `open` / `title` drive a `c-confirm` whose confirm calls `confirm()`, which does the same with
 * `purge: true` and says «Колекцію «X» видалено» (no «Скасувати»: nothing could be given back). A refusal is a toast of its reason:
 * «Колекція ще генерує», «Галерея переноситься», «Диск не підключено» (with «Видалити лише записи»), «Колекцію не видалено». Call it in `setup`.
 */
export function useDeleteProject(options: DeleteOptions) {
  const { client, orpc } = useStudioApi();
  const queryClient = useQueryClient();
  const { bringBack } = useRestoreFrames();
  const offerForget = useForgetOffer();
  const { deletingId, run, refresh } = useDeleteCall(options);
  const open = ref(false);
  const asked = ref<Project | null>(null);
  const tally = ref<ProjectContents | null>(null);

  const title = computed(() =>
    asked.value === null ? '' : deleteQuestion(asked.value.name, tally.value),
  );

  /** Reads what the delete takes and opens the question. */
  async function ask(project: Project): Promise<void> {
    asked.value = project;
    tally.value = null;
    try {
      tally.value = await queryClient.query(
        orpc.projects.contents.queryOptions({ input: { id: project.id }, staleTime: 0 }),
      );
    } catch {
      tally.value = null;
    }
    open.value = true;
  }

  /**
   * Sends the project to the trash at once, with «Скасувати». The call and its toast are one task of the history's queue, so a Ctrl+Z
   * pressed meanwhile waits for the row this act makes.
   */
  async function trash(project: Project): Promise<void> {
    try {
      await holdActs(async () => {
        const went = await run(project, false);
        const again = async () => run(project, false);
        showToast(trashToast(project, went, { client, bringBack, refresh, again }));
      });
    } catch (error) {
      showToast(refusalOf(error));
    }
  }

  /**
   * Deletes a project for good. Files on a drive that is not there refuse it whole: the toast offers «Видалити лише записи», which ends
   * those frames' rows (their files stay) and then deletes the project again.
   */
  async function deleteForGood(project: Project): Promise<void> {
    try {
      await run(project, true);
      showToast({ text: deletedLine(projectName(project)) });
    } catch (error) {
      const lost = unreachableIds(error);
      if (lost === null) {
        showToast(refusalOf(error));
      } else {
        offerForget(refusalOf(error).text, lost, () => deleteForGood(project));
      }
    }
  }

  /** Deletes for good what was asked. */
  async function confirm(): Promise<void> {
    const project = asked.value;
    asked.value = null;
    if (project !== null) {
      await deleteForGood(project);
    }
  }

  return { open, title, deletingId, ask, trash, confirm };
}
