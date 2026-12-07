import { useQueryClient } from '@tanstack/vue-query';

import { useStudioApi } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { recordAct, swapFlips } from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { useWorkspaceActions } from './actions.ts';
import { useWorkspaces } from './queries.ts';
import { workspaceNow } from './workspace-flips.ts';
import { workspaceNameTaken } from './workspaces.ts';

import type { Workspace, WorkspaceId, WorkspaceSetLookInput } from '@onart/contracts';

const words = () => w().web.entities.workspace.look;

/** A pick of the look popover: the icon and/or the colour that changed (`null`: back to the default). */
export type WorkspaceLookChange = Omit<WorkspaceSetLookInput, 'id'>;

/**
 * The act of «Колір і значок…»: `workspaces.setLook` applied at once — the list shows the pick before the
 * studio answers, `workspace.changed` settles it. A refusal asks the list again (the pick is undone) and says «Не збережено»;
 * the act resolves whether it was stored. Call it in `setup`.
 */
function useWorkspaceLook(): (id: WorkspaceId, look: WorkspaceLookChange) => Promise<boolean> {
  const { client, orpc } = useStudioApi();
  const queryClient = useQueryClient();
  const listKey = orpc.workspaces.list.key({ type: 'query' });

  /** The icon and colour of the workspace `id` as the studio has them now, for the keys `look` names; a workspace that is gone ends the row. */
  async function lookNow(id: WorkspaceId, look: WorkspaceLookChange): Promise<WorkspaceLookChange> {
    return pickedOf(await workspaceNow(client, id), look);
  }

  return async (id, look) => {
    // the look that stands before the optimistic write below is what a flip puts back
    const before = pickedOf(
      queryClient.getQueryData<Workspace[]>(listKey)?.find((one) => one.id === id),
      look,
    );
    queryClient.setQueryData<Workspace[]>(listKey, (list) =>
      list?.map((one) => (one.id === id ? { ...one, ...definedOf(look) } : one)),
    );
    try {
      await client.workspaces.setLook({ id, ...look });
    } catch {
      showToast({ text: words().notSaved, failed: true });
      await queryClient.invalidateQueries({ queryKey: orpc.workspaces.key() });
      return false;
    }
    recordAct({
      label: words().changed,
      mark: 'look',
      ...swapFlips<WorkspaceLookChange>(before, {
        read: () => lookNow(id, look),
        write: async (value) => {
          await client.workspaces.setLook({ id, ...value });
          await queryClient.invalidateQueries({ queryKey: orpc.workspaces.key() });
        },
      }),
    });
    return true;
  };
}

/** The keys of `look` as the workspace `found` holds them now (`null`: the default); nothing for a workspace not known. */
function pickedOf(found: Workspace | undefined, look: WorkspaceLookChange): WorkspaceLookChange {
  if (found === undefined) {
    return {};
  }
  return {
    ...(look.icon === undefined ? {} : { icon: found.icon }),
    ...(look.color === undefined ? {} : { color: found.color }),
  };
}

/** The fields a pick set (`null` counts: it is the default); a field left out stays as it is. */
function definedOf(look: WorkspaceLookChange): Partial<Pick<Workspace, 'icon' | 'color'>> {
  return {
    ...(look.icon === undefined ? {} : { icon: look.icon }),
    ...(look.color === undefined ? {} : { color: look.color }),
  };
}

/** What the settings popover of a workspace calls (`c-workspace-look`): a pick of the look and the save of the name. */
interface WorkspaceSettingsActions {
  /** A colour or an icon was picked: the workspace takes it at once (nothing while there is no workspace). */
  pick: (change: WorkspaceLookChange) => void;
  /** The name was edited in place: the one rename of «Перейменувати» (its check and its toasts); resolves whether it was stored. */
  save: (name: string) => Promise<boolean>;
  /** Whether a typed name is another workspace's: the name field says so as it is typed (a `taken` that is always asked, never stale). */
  taken: (name: string) => boolean;
}

/**
 * The acts of the workspace's settings popover for the workspace `workspace()` names: the look through
 * `useWorkspaceLook` and the name through the same `rename` the menu's «Перейменувати» uses, so both say the same words. The head
 * of the panel and the collapsed panel's mark open the same popover with these. Call it in `setup`.
 */
export function useWorkspaceSettings(workspace: () => Workspace | null): WorkspaceSettingsActions {
  const setLook = useWorkspaceLook();
  const { rename } = useWorkspaceActions();
  const workspaces = useWorkspaces();
  return {
    taken: (name) => {
      const current = workspace();
      return current !== null && workspaceNameTaken(workspaces.data.value, current.id)(name);
    },
    pick: (change) => {
      const current = workspace();
      if (current !== null) {
        void setLook(current.id, change);
      }
    },
    save: (name) => {
      const current = workspace();
      return current === null ? Promise.resolve(false) : rename(current.id, name);
    },
  };
}
