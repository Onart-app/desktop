import { seesNormalOnly } from '../http/remote-guard.ts';

import type {
  AddWorkspace,
  AnonymousSessions,
  DeleteWorkspace,
  MaterialIcons,
  ListWorkspaces,
  WorkspaceContentsOf,
  MoveProject,
  OrderWorkspace,
  RenameWorkspace,
  SetWorkspaceLook,
  SetWorkspaceStorage,
} from '@onart/core';
import type { ApiContract, Workspace } from '@onart/contracts';
import type { implement } from '@orpc/server';

/** The implementer `createRouter` builds the router from. */
type Implementer = ReturnType<typeof implement<ApiContract>>;

/** `workspace` as the caller reads it: an agent's carries no `kind`, as every workspace it sees is a normal one. */
const forCaller = (context: unknown, workspace: Workspace): Workspace => {
  if (!seesNormalOnly(context)) {
    return workspace;
  }
  const plain = { ...workspace };
  delete plain.kind;
  return plain;
};

/** What the `workspaces` handlers call. */
export interface WorkspaceRoutes {
  listWorkspaces: ListWorkspaces;
  addWorkspace: AddWorkspace;
  /** `workspaces.order`: the user's own order of the workspaces, open to a phone guest. */
  orderWorkspace: OrderWorkspace;
  renameWorkspace: RenameWorkspace;
  /** `workspaces.setLook`: the icon and colour of a normal workspace. */
  setWorkspaceLook: SetWorkspaceLook;
  /** `workspaces.setStorage`: where a normal workspace's new projects are made; PC-only. */
  setWorkspaceStorage: SetWorkspaceStorage;
  /** `workspaces.contents`: what a delete would deal with, counted now (any host). */
  workspaceContents: WorkspaceContentsOf;
  /** `workspaces.delete`: a normal workspace and, by its fate, its projects and frames; PC-only, the user's alone. */
  deleteWorkspace: DeleteWorkspace;
  moveProject: MoveProject;
  /** `anonymous.start | status | end`: the user's alone, the agent guard refuses them to any other client. */
  anonymous: AnonymousSessions;
}

/** What the `looks` handlers call: the Material Symbols the look picker offers beyond the project's own icons. */
export interface LooksRoutes {
  looks: MaterialIcons;
}

/**
 * The handlers of the `workspaces`, `looks` and `anonymous` groups: each only calls its use case; `workspaces.list` leaves the
 * anonymous session out for an agent.
 */
export const workspacesRouter = (os: Implementer, deps: WorkspaceRoutes & LooksRoutes) => ({
  workspaces: {
    list: os.workspaces.list.handler(async ({ context }) =>
      (await deps.listWorkspaces({ normalOnly: seesNormalOnly(context) })).map((one) =>
        forCaller(context, one),
      ),
    ),
    add: os.workspaces.add.handler(async ({ input, context }) =>
      forCaller(context, await deps.addWorkspace(input)),
    ),
    order: os.workspaces.order.handler(async ({ input, context }) =>
      forCaller(context, await deps.orderWorkspace(input)),
    ),
    rename: os.workspaces.rename.handler(async ({ input, context }) =>
      forCaller(context, await deps.renameWorkspace(input)),
    ),
    setLook: os.workspaces.setLook.handler(async ({ input, context }) =>
      forCaller(context, await deps.setWorkspaceLook(input)),
    ),
    setStorage: os.workspaces.setStorage.handler(async ({ input, context }) =>
      forCaller(context, await deps.setWorkspaceStorage(input)),
    ),
    contents: os.workspaces.contents.handler(({ input }) => deps.workspaceContents(input)),
    delete: os.workspaces.delete.handler(({ input }) => deps.deleteWorkspace(input)),
    moveProject: os.workspaces.moveProject.handler(({ input }) => deps.moveProject(input)),
  },
  looks: {
    // the use case's list is read-only; the contract's output is a plain array
    materialIcons: os.looks.materialIcons.handler(async () => [...(await deps.looks.list())]),
  },
  anonymous: {
    start: os.anonymous.start.handler(() => deps.anonymous.start()),
    status: os.anonymous.status.handler(() => deps.anonymous.status()),
    end: os.anonymous.end.handler(({ input }) => deps.anonymous.end(input)),
  },
});
