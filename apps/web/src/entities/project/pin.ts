import { useQueryClient } from '@tanstack/vue-query';

import { useStudioApi } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { recordAct, projectName } from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';

import type { Project } from '@onart/contracts';

const words = () => w().web.entities.project.acts;

/**
 * `projects.pin` for the row's menu: `(project, pinned)` pins or unpins the project and refetches the
 * projects, resolving `true`; the row then moves (into «Закріплені» as its last row, or back to its place by activity).
 * No toast on success (the move is the feedback), «Не закріплено» / «Не відкріплено» on a refusal (the project is gone);
 * the pin is a row of the action history (its undo is the other state; a project deleted meanwhile ends the row). Call it in `setup`.
 */
export function usePinProject(): (project: Project, pinned: boolean) => Promise<boolean> {
  const { client, orpc } = useStudioApi();
  const queryClient = useQueryClient();
  const refresh = (): Promise<void> =>
    queryClient.invalidateQueries({ queryKey: orpc.projects.key() });

  /** Sets the pin of `project` and reads the list again; a flip rethrows what fails. */
  async function setPin(project: Project, pinned: boolean): Promise<void> {
    await client.projects.pin({ id: project.id, pinned });
    await refresh();
  }

  return async (project, pinned) => {
    try {
      await client.projects.pin({ id: project.id, pinned });
    } catch {
      showToast({ text: pinned ? words().pinFailed : words().unpinFailed, failed: true });
      return false;
    }
    await refresh();
    recordAct({
      mark: 'pin',
      label: pinned ? words().pinned(projectName(project)) : words().unpinned(projectName(project)),
      undo: () => setPin(project, !pinned),
      redo: () => setPin(project, pinned),
    });
    return true;
  };
}
