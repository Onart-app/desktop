import type { Workspace, WorkspaceId } from '@onart/contracts';

/** The first normal workspace by position: where a project lands when its caller names none. */
export const firstNormalWorkspace = (workspaces: readonly Workspace[]): Workspace | undefined =>
  workspaces.find((workspace) => workspace.kind === 'normal');

/** The ids of the anonymous workspaces among `workspaces` (at most one exists). */
export const anonymousWorkspaceIds = (workspaces: readonly Workspace[]): ReadonlySet<WorkspaceId> =>
  new Set(
    workspaces
      .filter((workspace) => workspace.kind === 'anonymous')
      .map((workspace) => workspace.id),
  );
