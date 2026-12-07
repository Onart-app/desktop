import { useQueryClient } from '@tanstack/vue-query';

import { useStudioApi } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { recordAct, workspaceName } from '../../shared/lib/index.ts';
import { askOrder, showToast } from '../../shared/ui/index.ts';
import { newWorkspaceName, placeBack, workspaceRefusalReason } from './workspaces.ts';
import {
  workspaceAddFlips,
  workspaceMoveFlips,
  workspaceNow,
  workspaceRenameFlips,
} from './workspace-flips.ts';

import type { Project, Workspace, WorkspaceId, WorkspaceOrderInput } from '@onart/contracts';
import type { MenuPlace } from '../../shared/ui/index.ts';
const words = () => w().web.entities.workspace;

/** What the acts on workspaces hand back to the head: add, rename, order, and a project's move with its undo. */
interface WorkspaceActions {
  /** Adds a workspace named «Простір N» (the first free N) at once; resolves it, or `null` after a toast. */
  add: (workspaces: readonly Workspace[]) => Promise<Workspace | null>;
  /** Renames; a name another has is a toast «Така назва вже є», any other failure «Не перейменовано»; resolves whether it was stored. */
  rename: (id: WorkspaceId, name: string) => Promise<boolean>;
  /**
   * Puts workspace `id` at `place` among the user's workspaces (`workspaces`, in his order now), and answers whether the studio took it: one toast
   * «Порядок змінено» with «Скасувати», which puts it back where it stood.
   */
  order: (workspaces: readonly Workspace[], id: WorkspaceId, place: MenuPlace) => Promise<boolean>;
  /** Moves a project into `target` and offers «Скасувати» in a toast, which moves it back. */
  moveProject: (project: Project, target: Workspace) => Promise<boolean>;
}

/**
 * The acts on workspaces with their words: `workspaces.add | rename | order | moveProject`, then the lists they
 * change are asked again (the events say the same later; a project's move also tells `workspace.changed`, which recounts the
 * favourite and trashed frames of both workspaces). Each is a row of the action history (`workspace-flips.ts`): a rename and a
 * move swap the value that stands now for the one they replaced; an add is taken back by deleting the workspace while it is still empty.
 * Call it in `setup`.
 */
export function useWorkspaceActions(): WorkspaceActions {
  const { client, orpc } = useStudioApi();
  const queryClient = useQueryClient();

  const io = {
    client,
    refresh: () => queryClient.invalidateQueries({ queryKey: orpc.workspaces.key() }),
    refreshProjects: () => queryClient.invalidateQueries({ queryKey: orpc.projects.key() }),
  };

  async function add(workspaces: readonly Workspace[]): Promise<Workspace | null> {
    try {
      const made = await client.workspaces.add({ name: newWorkspaceName(workspaces) });
      // the new workspace comes with its empty project, which the page opens on
      await Promise.all([io.refresh(), io.refreshProjects()]);
      recordAct({
        label: words().acts.added(made.name),
        mark: 'workspace',
        ...workspaceAddFlips(io, made),
      });
      return made;
    } catch {
      showToast({ text: words().acts.addFailed, failed: true });
      return null;
    }
  }

  async function rename(id: WorkspaceId, name: string): Promise<boolean> {
    // the name before: the list the panel holds, else the studio's
    const was =
      queryClient
        .getQueryData<Workspace[]>(orpc.workspaces.list.key({ type: 'query' }))
        ?.find((one) => one.id === id)?.name ??
      (await workspaceNow(client, id).catch(() => null))?.name;
    try {
      await client.workspaces.rename({ id, name });
    } catch (error) {
      const taken = workspaceRefusalReason(error) === 'name-taken';
      showToast({ text: taken ? w().common.nameTaken : words().acts.renameFailed, failed: !taken });
      return false;
    }
    await io.refresh();
    if (was !== undefined && was !== name) {
      recordAct({
        label: words().acts.renamed(name),
        mark: 'workspace',
        ...workspaceRenameFlips(io, id, was),
      });
    }
    return true;
  }

  async function moveProject(project: Project, target: Workspace): Promise<boolean> {
    try {
      await client.workspaces.moveProject({ projectId: project.id, workspaceId: target.id });
    } catch {
      showToast({ text: words().acts.moveFailed, failed: true });
      return false;
    }
    await io.refreshProjects();
    showToast({
      text: words().acts.projectMoved(workspaceName(target)),
      mark: 'workspace' as const,
      ...workspaceMoveFlips(io, project),
    });
    return true;
  }

  function order(
    workspaces: readonly Workspace[],
    id: WorkspaceId,
    place: MenuPlace,
  ): Promise<boolean> {
    const back = placeBack(workspaces, id);
    // the menu's places name the values of its rows, which are workspace ids
    const send = (at: MenuPlace) => client.workspaces.order({ id, ...at } as WorkspaceOrderInput);
    return askOrder(() => send(place), back === undefined ? undefined : () => send(back));
  }

  return { add, rename, order, moveProject };
}
