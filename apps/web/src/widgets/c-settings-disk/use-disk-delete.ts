import { useQueryClient } from '@tanstack/vue-query';
import { ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { leaveProject, projectDeletedKeys, useProjects } from '../../entities/project/index.ts';
import { useDiskSelection } from '../../entities/storage/index.ts';
import { useRestoreFrames } from '../../features/frame-actions/index.ts';
import { useForGoodAsk, useSharedAsk } from '../../features/model-delete/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { useConfirmAsk } from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { removeRow } from './disk-delete.ts';
import { refusalOf, sayDeleted } from './disk-toast.ts';

import type { LeaveOptions } from '../../entities/project/index.ts';
import type { Went } from './disk-delete.ts';
import type { ProjectId, StorageItem } from '@onart/contracts';

/**
 * The step before a collection goes: when it is the one open in the gallery, the page leaves it for another of its workspace (`leaveProject`, the projects panel's own). The settings window rides over the
 * studio page, so the gallery behind it is the route's project, and the move keeps the window's query. Call it in `setup`.
 */
function useLeaveOpen(): (projectId: ProjectId) => void {
  const route = useRoute();
  const router = useRouter();
  const projects = useProjects();
  const options: LeaveOptions = {
    selectedId: () =>
      route.name === 'project' && typeof route.params.projectId === 'string'
        ? (route.params.projectId as ProjectId)
        : null,
    projects: () => projects.data.value ?? [],
    onLeave: (id) => {
      void router.replace({ name: 'project', params: { projectId: id }, query: route.query });
    },
  };
  return (projectId) => {
    const project = projects.data.value?.find((one) => one.id === projectId);
    if (project !== undefined) {
      leaveProject(options, project);
    }
  };
}

/**
 * «Видалити» of the section: deletes every ticked row at once through its own `free` (`removeRow`) and says it in ONE toast whose «Скасувати» brings back every part that can come
 * back (the holds of the model deletes, a collection with its frames; an engine build cannot) and whose redo deletes them again (`sayDeleted`). An engine build asks first (`buildAsk`, it cannot be
 * undone); a file other models need asks once, naming them (`sharedAsk`); a file the Recycle Bin cannot hold asks «назавжди?» (`forGoodAsk`) and goes again with the word. A row the studio refuses
 * says why in a toast and the others go on. A collection that is open in the gallery is left first, as the projects panel leaves it (`leaveProject`). The ticks are dropped when something went. Call it in `setup`; the page draws the three asks.
 */
export function useDiskDelete() {
  const { client, orpc } = useStudioApi();
  const queryClient = useQueryClient();
  const selection = useDiskSelection();
  const { bringBack } = useRestoreFrames();
  const forGoodAsk = useForGoodAsk();
  const sharedAsk = useSharedAsk();
  const buildAsk = useConfirmAsk<readonly string[]>([]);
  const busy = ref(false);
  const leave = useLeaveOpen();

  const deps = {
    client,
    askForGood: (file: { name: string; bytes: number | null }) => forGoodAsk.ask(file),
    bringBack: (ids: Parameters<typeof bringBack>[0]) => bringBack(ids),
    refreshProjects: async (): Promise<void> => {
      await Promise.all(
        projectDeletedKeys(orpc).map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      );
    },
    leave,
  };

  /** Whether the ticked rows may go on: engine builds and files other models need are asked once each. */
  async function agreed(items: readonly StorageItem[]): Promise<boolean> {
    const builds = items.filter((item) => item.free?.via === 'engine-build');
    if (builds.length > 0 && !(await buildAsk.ask(builds.map((item) => item.label)))) {
      return false;
    }
    const shared = items.filter((item) => item.usedBy.length > 0);
    return (
      shared.length === 0 ||
      (await sharedAsk.ask({
        name: shared.map((item) => item.label).join(', '),
        models: [...new Set(shared.flatMap((item) => item.usedBy))],
      }))
    );
  }

  /** Deletes `items` in turn; true when something went. */
  async function run(items: readonly StorageItem[]): Promise<boolean> {
    if (busy.value || items.length === 0 || !(await agreed(items))) {
      return false;
    }
    busy.value = true;
    const went: Went[] = [];
    let refused: { item: StorageItem; error: unknown } | null = null;
    try {
      for (const item of items) {
        try {
          const one = await removeRow(deps, item);
          if (one !== null) {
            went.push(one);
          }
        } catch (error) {
          refused ??= { item, error };
        }
      }
    } finally {
      busy.value = false;
    }
    if (refused !== null) {
      showToast(refusalOf(refused.item, refused.error));
    }
    if (went.length > 0) {
      selection.clear();
      sayDeleted(went);
    }
    return went.length > 0;
  }

  return { run, busy, forGoodAsk, sharedAsk, buildAsk };
}
