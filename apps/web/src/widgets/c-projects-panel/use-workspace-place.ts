import { w } from '../../shared/i18n/index.ts';
import { workspacePlace } from '@onart/contracts';
import { useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed } from 'vue';

import { placeRights, workspaceNow } from '../../entities/workspace/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { isLoopbackHost, shellBridge, swapFlips } from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { folderRefusalLine } from './folder-refusal.ts';

import type { Workspace, WorkspaceId } from '@onart/contracts';
import type { ComputedRef } from 'vue';
import type { PlaceRights } from '../../entities/workspace/index.ts';

/** The words of the reasons only `workspaces.setStorage` has (the folder judge's are `invalidFolderLine`'s). */
const placeLines = (): Readonly<Record<string, string>> => ({
  overlap: w().web.widgets.cProjectsPanel.place.overlap,
  anonymous: w().web.widgets.cProjectsPanel.place.anonymous,
});

/** What a refused `workspaces.setStorage` reads as. */
const placeRefusalLine = (error: unknown, typed: string): string =>
  folderRefusalLine(error, typed, placeLines(), w().web.widgets.cProjectsPanel.place.failed);

/** What the settings popover's «Місце» row reads and calls. */
interface WorkspacePlaceActions {
  /** The folder the workspace's new projects are made in (`workspacePlace`); null while the gallery is not known or for a session. */
  place: ComputedRef<string | null>;
  /** The user set a place of his own (so «Як усталено» shows). */
  own: ComputedRef<boolean>;
  /** What this device may do with the place: the shell's folder dialog on the PC, «Як усталено» in any tab on the PC, the phone only reads. */
  rights: ComputedRef<PlaceRights>;
  /** The place row: the shell's folder dialog opens at the current place; the chosen folder is stored (a refusal is a toast). */
  change: () => Promise<void>;
  /** «Як усталено»: back to `<gallery>\<folder>`. */
  reset: () => Promise<void>;
}

/**
 * The «Місце» row of the workspace's settings popover for the workspace `workspace()` names: its place in
 * force, and the acts `workspaces.setStorage` stands behind. Existing projects stay where they are; only new ones go to the
 * new place. Call it in `setup`.
 */
export function useWorkspacePlace(workspace: () => Workspace | null): WorkspacePlaceActions {
  const { client, orpc } = useStudioApi();
  const queryClient = useQueryClient();
  const gallery = useQuery(
    orpc.settings.get.queryOptions({ select: (settings) => settings.pathsInForce.gallery }),
  );
  const place = computed(() => {
    const current = workspace();
    return current === null || gallery.data.value === undefined
      ? null
      : workspacePlace(current, gallery.data.value);
  });

  /** Stores `root` (null: the default) on the workspace `id` and reads the workspaces again; a refusal is thrown. */
  async function putOrThrow(id: WorkspaceId, root: string | null): Promise<void> {
    await client.workspaces.setStorage({ id, root });
    await queryClient.invalidateQueries({ queryKey: orpc.workspaces.key() });
  }

  /** Stores `root`; a refusal is a toast and answers false. */
  async function put(id: WorkspaceId, root: string | null): Promise<boolean> {
    try {
      await putOrThrow(id, root);
    } catch (error) {
      showToast({ text: placeRefusalLine(error, root ?? ''), failed: true });
      return false;
    }
    return true;
  }

  /** The place the workspace `id` has now (`null`: the default); a workspace that is gone ends the row. */
  async function placeNow(id: WorkspaceId): Promise<string | null> {
    return (await workspaceNow(client, id)).storageRoot?.win ?? null;
  }

  /** Stores `root` and says so with «Скасувати», a row of the history whose flips swap the place of that workspace, whichever is on screen by then. */
  async function store(root: string | null): Promise<void> {
    const current = workspace();
    if (current === null) {
      return;
    }
    const before = current.storageRoot?.win ?? null;
    if (await put(current.id, root)) {
      showToast({
        text: w().web.widgets.cProjectsPanel.place.changed,
        mark: 'workspace' as const,
        ...swapFlips<string | null>(before, {
          read: () => placeNow(current.id),
          write: (value) => putOrThrow(current.id, value),
        }),
      });
    }
  }

  return {
    place,
    own: computed(() => workspace()?.storageRoot != null),
    rights: computed(() =>
      placeRights(isLoopbackHost(window.location.hostname), shellBridge() !== undefined),
    ),
    change: async () => {
      const bridge = shellBridge();
      if (bridge === undefined) {
        return;
      }
      let chosen: string | null;
      try {
        chosen = await (place.value === null
          ? bridge.pickFolder('place')
          : bridge.pickFolder('place', place.value));
      } catch {
        showToast({ text: w().common.folderPickerFailed, failed: true });
        return;
      }
      if (chosen !== null) {
        await store(chosen);
      }
    },
    reset: () => store(null),
  };
}
