import {
  ACTIVE_JOB_STATES,
  makeDeleteProject,
  makeReleaseSectionNotes,
  makeProjectDelete,
  makeTrashProject,
  makeUndeleteProject,
  projectHolds,
  projectHoldsTexts,
} from '@onart/core';
import { systemClock } from '@onart/infra';

import type { RouterContext } from './router-context.ts';
import type { ProjectId } from '@onart/contracts';
import type {
  DeleteProjectDeps,
  EnsureCollection,
  ImportLock,
  makeFrameActions,
  UndeleteProject,
} from '@onart/core';

/** Whether a job of the project is queued, waiting or running: what keeps it from being deleted or relocated. */
export const projectIsBusy =
  (jobs: RouterContext['stores']['jobs']) =>
  (projectId: ProjectId): boolean =>
    jobs.list({ projectId, states: ACTIVE_JOB_STATES, limit: 1 }).length > 0;

/** Whether the project holds something of the user's (a frame, a reference or a saved text): what `ifEmpty` refuses, and what a workspace's delete counts as empty. */
export const projectHoldsAnything =
  ({ stores }: Pick<RouterContext, 'stores'>) =>
  (projectId: ProjectId): boolean =>
    projectHolds(stores.frames, stores.assets, projectId) ||
    projectHoldsTexts(stores.presets, projectId);

/**
 * What `makeDeleteProject` stands on, over the stores: busy means a job of the project is queued, waiting or running; the close
 * runs under the project's import lock (`quiet`); the files go through `purgeProject` (the frame actions' lock), or with `emptied`
 * for a project whose frames a workspace delete has moved out.
 */
export const projectDeletion = (
  { stores, bus }: Pick<RouterContext, 'stores' | 'bus'>,
  importLock: ImportLock,
  removeFiles: DeleteProjectDeps['removeFiles'],
): DeleteProjectDeps => ({
  projects: stores.projects,
  bus,
  busy: projectIsBusy(stores.jobs),
  holds: projectHoldsAnything({ stores }),
  quiet: (projectId, work) => importLock.run(projectId, () => Promise.try(work)),
  clock: systemClock,
  removeFiles,
  releaseBoardNotes: makeReleaseSectionNotes({ ...stores, bus }),
});

/**
 * `projects.delete` and `projects.undelete` over the stores, unguarded (the router wraps them in the gallery-move
 * guard): `purge` and `ifEmpty` delete for good through `purgeProject`, anything else sends the frames to the trash through
 * `trashProject` and makes the project a soft tombstone, which `undelete` brings back.
 */
export const buildProjectDelete = (
  context: Pick<RouterContext, 'stores' | 'bus'>,
  importLock: ImportLock,
  frameActions: ReturnType<typeof makeFrameActions>,
  ensureCollection: EnsureCollection,
): { deleteProject: ReturnType<typeof makeProjectDelete>; undeleteProject: UndeleteProject } => {
  const { stores, bus } = context;
  const deletion = projectDeletion(context, importLock, frameActions.purgeProject);
  return {
    deleteProject: makeProjectDelete(
      {
        purge: makeDeleteProject(deletion),
        trash: makeTrashProject({
          ...deletion,
          workspaces: stores.workspaces,
          trashFrames: frameActions.trashProject,
        }),
      },
      { projects: stores.projects, ensureCollection },
    ),
    undeleteProject: makeUndeleteProject({
      projects: stores.projects,
      workspaces: stores.workspaces,
      bus,
    }),
  };
};
