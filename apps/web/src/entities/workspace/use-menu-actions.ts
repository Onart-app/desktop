import { toValue } from 'vue';

import { useWorkspaceActions } from './actions.ts';
import { useWorkspaceStore } from './store.ts';
import { useAnonymousSession } from './use-anonymous.ts';
import { WORKSPACE_ROW, workspaceSettingsOf } from './workspaces.ts';

import type { ProjectId, Workspace, WorkspaceId } from '@onart/contracts';
import type { MaybeRefOrGetter } from 'vue';

/** What the owner of a workspace menu lends the shared acts. */
interface MenuActionsOptions {
  /** The user's workspaces in their order (the new one takes a free name among them). */
  workspaces: MaybeRefOrGetter<readonly Workspace[]>;
  /** A workspace was picked (or just made): the page shows it. */
  select: (id: WorkspaceId) => void;
  /** The anonymous session is on (started or found live): the page shows its project. */
  enterSession: (projectId: ProjectId) => void;
  /** A workspace row's settings button was pressed: its popover opens, the page keeps what it shows. Without it the menu has no such button. */
  openSettings?: (id: WorkspaceId) => void;
}

/**
 * The rows every workspace menu shares (the panel head's and the session head's), one owner so the same row
 * does the same in both: «Новий простір» makes the workspace at once, shows it and asks its panel to open its settings with the name
 * selected (`useWorkspaceStore().askSettings`); «Анонімний сеанс» starts the session or enters the live one; the end button
 * begins the end of the session (`WORKSPACE_ROW.end`); a workspace's settings button asks `openSettings`; a workspace's id shows that workspace. The result answers whether the value was
 * one of these. Call it in `setup`.
 */
export function useWorkspaceMenuActions(options: MenuActionsOptions): (value: string) => boolean {
  const { add } = useWorkspaceActions();
  const session = useAnonymousSession();
  const store = useWorkspaceStore();

  async function addWorkspace(): Promise<void> {
    const made = await add(toValue(options.workspaces));
    if (made !== null) {
      store.askSettings(made.id);
      options.select(made.id);
    }
  }

  async function enterSession(): Promise<void> {
    const started = await session.start();
    if (started !== null) {
      options.enterSession(started.projectId);
    }
  }

  return (value) => {
    const settingsOf = workspaceSettingsOf(value);
    if (settingsOf !== null) {
      options.openSettings?.(settingsOf);
    } else if (value === WORKSPACE_ROW.add) {
      void addWorkspace();
    } else if (value === WORKSPACE_ROW.anonymous) {
      void enterSession();
    } else if (value === WORKSPACE_ROW.end) {
      void session.requestEnd();
    } else if (toValue(options.workspaces).some((one) => one.id === value)) {
      options.select(value as WorkspaceId);
    } else {
      return false;
    }
    return true;
  };
}
