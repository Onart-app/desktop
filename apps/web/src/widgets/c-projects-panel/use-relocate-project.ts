import { w } from '../../shared/i18n/index.ts';
import { useQueryClient } from '@tanstack/vue-query';

import { useStudioApi } from '../../shared/api/index.ts';
import { ActEnded, DEAD_REASONS } from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { folderRefusalLine } from './folder-refusal.ts';

import type { ActFlip } from '../../shared/lib/index.ts';
import type { Project, ProjectId, ProjectRelocated } from '@onart/contracts';

/** The words of the reasons only `projects.relocate` has (the folder judge's are `pathReasonLine`'s, the conflicts `conflictLine`'s). */
const relocateLines = (): Readonly<Record<string, string>> => ({
  overlap: w().web.widgets.cProjectsPanel.relocate.overlap,
  'no-files': w().web.widgets.cProjectsPanel.relocate.noFiles,
  anonymous: w().web.widgets.cProjectsPanel.relocate.anonymous,
});

/** Per project, which relocation is the latest one: the studio's `undo` takes back only that, so an older row of the history is over. */
const latest = new Map<ProjectId, number>();

/** What a refused `projects.relocate` reads as; a path the schema refused (no reason) is «Неповний шлях». */
const relocateRefusalLine = (error: unknown, typed: string): string =>
  folderRefusalLine(error, typed, relocateLines(), w().web.widgets.cProjectsPanel.relocate.failed);

/**
 * The toast of a done relocation: how many of the project's frames were found in the new folder («Знайдено 147 з 147 кадрів»;
 * a project with none says only that the folder changed), and how many sidecar files could not be rewritten (a second call
 * with the same folder finishes them).
 */
function relocatedText(
  done: Pick<ProjectRelocated, 'frames' | 'found' | 'failedSidecars'>,
): string {
  const head =
    done.frames === 0
      ? w().common.folderChanged
      : w().web.widgets.cProjectsPanel.relocate.found({
          found: done.found,
          frames: done.frames,
          noun: w().web.shared.lib.plural.frameGenitive(done.frames),
        });
  return done.failedSidecars.length === 0
    ? head
    : w().web.widgets.cProjectsPanel.relocate.withSidecars(head, done.failedSidecars.length);
}

/**
 * «Змінити теку…» of a project: `(project, folder)` calls `projects.relocate`. Done, it says the counts in
 * a toast with, when the folder changed, «Скасувати» (the call again with the old root and `undo`, which the studio takes back without the files check),
 * and the frames, turns, jobs and the projects are read again from the new place (the rows' paths changed, as after a gallery
 * move); it resolves null. A refusal shows nothing: it resolves the refusal's words, for the dialog to keep its draft and
 * say them in the field. Call it in `setup`.
 */
export function useRelocateProject() {
  const { client, orpc } = useStudioApi();
  const queryClient = useQueryClient();

  const reread = (): Promise<unknown> =>
    Promise.all(
      [orpc.projects.key(), orpc.frames.key(), orpc.turns.key(), orpc.jobs.key()].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      ),
    );

  /**
   * The two sides of a relocation's row. The studio takes back only the last change (`undo`), so the undo is allowed while this row's
   * relocation is the project's latest one; a later relocation ends the older rows. The redo relocates to the folder again (the files
   * check runs) and makes this row's relocation the latest.
   */
  function relocationFlips(project: Project, folder: string): { undo: ActFlip; redo: ActFlip } {
    const back = project.outputRoot.win;
    latest.set(project.id, (latest.get(project.id) ?? 0) + 1);
    const mine = latest.get(project.id);
    return {
      undo: async () => {
        if (latest.get(project.id) !== mine) {
          throw new ActEnded(DEAD_REASONS.superseded);
        }
        await client.projects.relocate({ id: project.id, outputRoot: back, undo: true });
        await reread();
      },
      redo: async () => {
        await client.projects.relocate({ id: project.id, outputRoot: folder });
        latest.set(project.id, mine ?? 0);
        await reread();
      },
    };
  }

  return async (project: Project, folder: string): Promise<string | null> => {
    try {
      const done = await client.projects.relocate({ id: project.id, outputRoot: folder });
      await reread();
      // the current folder again only finishes the sidecars: nothing changed that «Скасувати» could take back
      const moved = done.project.outputRoot.win !== project.outputRoot.win;
      const text = relocatedText(done);
      showToast(
        moved ? { text, mark: 'folder' as const, ...relocationFlips(project, folder) } : { text },
      );
      return null;
    } catch (error) {
      return relocateRefusalLine(error, folder);
    }
  };
}
