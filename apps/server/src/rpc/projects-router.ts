import { authored, seesNormalOnly } from '../http/remote-guard.ts';

import type {
  AddProject,
  DeleteProject,
  ListProjects,
  OrderProject,
  PinProject,
  ProjectContentsOf,
  RelocateProject,
  RenameProject,
  UndeleteProject,
} from '@onart/core';
import type { ApiContract } from '@onart/contracts';
import type { implement } from '@orpc/server';

/** The implementer `createRouter` builds the router from. */
type Implementer = ReturnType<typeof implement<ApiContract>>;

/** What the `projects` handlers call. */
export interface ProjectRoutes {
  listProjects: ListProjects;
  addProject: AddProject;
  /** `projects.rename`: the name only, open to a phone guest. */
  renameProject: RenameProject;
  /** `projects.pin`: a mark on the project, open to a phone guest. */
  pinProject: PinProject;
  /** `projects.order`: the user's own order and the pin by a drop, open to a phone guest. */
  orderProject: OrderProject;
  /** `projects.contents`: what a delete for good would take from a project, counted now (any host). */
  projectContents: ProjectContentsOf;
  /** `projects.delete`: to the trash, or with `purge` the project, its rows and every file its rows name; PC-only. */
  deleteProject: DeleteProject;
  /** `projects.undelete`: brings back a project sent to the trash; PC-only. */
  undeleteProject: UndeleteProject;
  /** `projects.relocate`: points a project at the folder that now holds its files; PC-only. */
  relocateProject: RelocateProject;
}

/** The handlers of the `projects` group: each only calls its use case; `createRouter` spreads them into the router. */
export const projectsRouter = (os: Implementer, deps: ProjectRoutes) => ({
  projects: {
    list: os.projects.list.handler(({ input, context }) =>
      deps.listProjects({ normalOnly: seesNormalOnly(context), recheck: input?.recheck }),
    ),
    add: os.projects.add.handler(({ input }) => deps.addProject(input)),
    rename: os.projects.rename.handler(({ input }) => deps.renameProject(input)),
    pin: os.projects.pin.handler(({ input }) => deps.pinProject(input)),
    order: os.projects.order.handler(({ input }) => deps.orderProject(input)),
    contents: os.projects.contents.handler(({ input }) => deps.projectContents(input)),
    delete: os.projects.delete.handler(({ input, context }) =>
      deps.deleteProject(authored(input, context)),
    ),
    undelete: os.projects.undelete.handler(({ input }) => deps.undeleteProject(input)),
    relocate: os.projects.relocate.handler(({ input }) => deps.relocateProject(input)),
  },
});
