import {
  frameIdsOf,
  makeClearFolders,
  makeDeleteProject,
  makeDeleteWorkspace,
  makeFilesOutOfReach,
  makeFramesInUse,
  makeMoveAssets,
  makeMoveOut,
  makeMoveProjectTexts,
  makeRemoveWorkspace,
  ownRefCount,
  projectTextCount,
  requireProject,
} from '@onart/core';
import { makeTrashDisk } from '@onart/infra';

import { projectDeletion, projectHoldsAnything, projectIsBusy } from './project-deletion.ts';
import { forgetPromptAssign } from './settings-prompts.ts';

import type { RouterContext } from './router-context.ts';
import type { WorkspaceId } from '@onart/contracts';
import type { WorkspaceRoutes } from './rpc/workspaces-router.ts';
import type {
  AddProject,
  DeleteProjectDeps,
  ImportLock,
  makeFrameActions,
  MoveProject,
} from '@onart/core';

/**
 * What a workspace's removal ends with it, from the stores: its «добірки» and its board's notes. `workspaces.contents` and
 * `workspaces.delete` read the same.
 */
export const workspaceKeeps = (stores: RouterContext['stores']) => ({
  selections: (workspaceId: WorkspaceId) => stores.collections.list(workspaceId).length,
  notes: (workspaceId: WorkspaceId) => stores.boards.notes(workspaceId),
});

/** What `workspaces.delete` takes besides the stores: the project routes' `add` and the frame actions it calls. */
export interface WorkspaceDeleteParts {
  addProject: AddProject;
  importLock: ImportLock;
  frameActions: ReturnType<typeof makeFrameActions>;
}

/**
 * `workspaces.delete` over the stores, inside the gallery-move guard and holding no lock of its own: each step takes
 * the locks of its own path (a purge of frames, a move of frames, a project's deletion under its import lock, a project's
 * move). It deletes projects through two `makeDeleteProject`s of its own, unguarded (the guard is around the whole call): the
 * plain one, and one whose files go through `purgeProject` with `emptied`, which refuses a project that holds an active frame again.
 */
export const buildWorkspaceDelete = (
  context: Pick<RouterContext, 'stores' | 'bus' | 'galleryMove' | 'settings'>,
  parts: WorkspaceDeleteParts,
  moveProject: MoveProject,
): WorkspaceRoutes['deleteWorkspace'] => {
  const { stores, bus, galleryMove } = context;
  const { frameActions, importLock } = parts;
  const projectDeps = (removeFiles: DeleteProjectDeps['removeFiles']) =>
    projectDeletion(context, importLock, removeFiles);
  const moveTexts = makeMoveProjectTexts({ presets: stores.presets, bus });
  const moveAssets = makeMoveAssets({
    assets: stores.assets,
    files: stores.files,
    disk: makeTrashDisk(),
  });
  const deleteWorkspace = makeDeleteWorkspace({
    workspaces: stores.workspaces,
    projects: stores.projects,
    activity: stores.projectActivity,
    bus,
    busy: projectIsBusy(stores.jobs),
    holds: projectHoldsAnything(context),
    ...workspaceKeeps(stores),
    frames: {
      idsOf: (projectId, status) => frameIdsOf(stores.frames, projectId, status),
      refs: (project) => ownRefCount(stores.assets, project),
      texts: (project) => projectTextCount(stores.presets, project.id),
      moveTexts: (from, to) => {
        moveTexts(from.id, to.id);
      },
      filesOutOfReach: makeFilesOutOfReach({
        frames: stores.frames,
        assets: stores.assets,
        files: stores.files,
      }),
      inUse: makeFramesInUse({ jobs: stores.jobs }),
      purge: (ids) => frameActions.purgeFrames({ ids }),
      move: makeMoveOut(stores.frames, ({ ids, projectId }) =>
        frameActions.moveFrames({ ids, projectId, rowOnlyIfGone: true }),
      ),
      clearFolders: makeClearFolders({ ...stores, exclusive: frameActions.exclusive }),
      // as `frames.move`: the target's import lock, then the frame lock, and both projects read inside them (a relocate may
      // have changed a root; it holds the same locks), so no import races the dedupe and no file lands in an old root
      moveAssets: (from, to) =>
        importLock.run(to.id, () =>
          frameActions.exclusive(() =>
            moveAssets(
              requireProject(stores.projects, from.id),
              requireProject(stores.projects, to.id),
            ),
          ),
        ),
    },
    deleteProject: makeDeleteProject(projectDeps(frameActions.purgeProject)),
    deleteEmptiedProject: makeDeleteProject(
      projectDeps((project) => frameActions.purgeProject(project, { emptied: true })),
    ),
    moveProject,
    addProject: parts.addProject,
    remove: makeRemoveWorkspace({
      workspaces: stores.workspaces,
      projects: stores.projects,
      bus,
      endTombstone: frameActions.endTombstone,
    }),
  });
  return (input) =>
    galleryMove.guard(async () => {
      const deleted = await deleteWorkspace(input);
      // the workspace's place in the prompt mapping goes with it; its profile and the texts in it stay
      await forgetPromptAssign(context.settings, deleted.id);
      return deleted;
    });
};
