import { existsSync } from 'node:fs';

import {
  forgetProjectJobs,
  makeAddProject,
  makeAddWorkspace,
  makeAnonymousSession,
  makeEnsureCollection,
  makeDragFile,
  makeFrameActions,
  makeFramesInUse,
  makeImportAsset,
  makeImportFrames,
  makeKeepJournal,
  makeListProjects,
  makeGetFrame,
  makeListWorkspaces,
  makeMoveProject,
  makeOrderProject,
  makeOrderWorkspace,
  makePinProject,
  makeProjectContents,
  makeRelocateProject,
  makeRevealFrame,
  makeRenameProject,
  makeRenameWorkspace,
  makeSetWorkspaceLook,
  modelShortName,
  makeSetWorkspaceStorage,
  makeStopProjectJobs,
  makeTurnSheet,
  makeUploadAsset,
  makeWorkspaceContents,
  ownRefCount,
  projectTextCount,
  refuseStopInSession,
} from '@onart/core';
import {
  COMFY_CANCEL_WAIT_MS,
  makeContactSheets,
  makeSessionFolders,
  isFolderOccupied,
  randomIds,
  systemClock,
  systemTimers,
} from '@onart/infra';

import { engineFolderShownOf } from './engine-home.ts';
import { buildOutputRootJudge, buildOutputRootPolicy } from './output-root.ts';
import { driveRefusal, notAFolderRefusal } from './paths-policy.ts';
import { buildWorkspaceDelete, workspaceKeeps } from './build-workspace-delete.ts';
import { buildProjectDelete, projectIsBusy } from './project-deletion.ts';
import { galleryFolder, galleryTrashFolder, trashPlaces } from './trash.ts';
import { wireMaterialIcons } from './material-icons.ts';

import type { Project } from '@onart/contracts';
import type { RouterContext } from './router-context.ts';
import type { RouterDeps } from './rpc/router.ts';
import type { ProjectRoutes } from './rpc/projects-router.ts';
import type { LooksRoutes, WorkspaceRoutes } from './rpc/workspaces-router.ts';
import type {
  AddProject,
  EnsureCollection,
  ImportLock,
  makeEnsureThread,
  RelocationDeps,
  RevealFrame,
  DragFile,
  TurnSheet,
} from '@onart/core';

/** The short name in a kept or dragged frame's file name: the model's manifest's, or its id's when its adapter is gone. */
const shortNameIn =
  (adapters: RouterContext['adapters']): RelocationDeps['short'] =>
  (model) =>
    modelShortName(adapters.get(model)?.manifest ?? { id: model });

/**
 * `frames.vote | trash | restore | move | order | duplicate | comment | purge` and `purgeProject` over the stores, not yet guarded: the
 * router gets them through `guardFrameActions`, `projects.delete` takes `purgeProject` inside its own guard. `move`
 * (and a restore into another project) takes the shared import lock before the actions' own lock, makes
 * its twin turns through `turns` and `ensureThread`, and is refused while a job reads a frame (`makeFramesInUse`).
 */
export const buildFrameActions = (
  {
    config,
    settings,
    previewCache,
    stores,
    bus,
    warn,
    adapters,
  }: Pick<
    RouterContext,
    'config' | 'settings' | 'previewCache' | 'stores' | 'bus' | 'warn' | 'adapters'
  >,
  relocation: Pick<RelocationDeps, 'ensureThread' | 'importLock'>,
): ReturnType<typeof makeFrameActions> => {
  const trash = trashPlaces(config, () => settings.config());
  // the plain import: the router's guards already hold the project of the frame whose refs or canvas enter it
  const uploadAsset = makeUploadAsset({
    assets: stores.assets,
    files: stores.files,
    projects: stores.projects,
    ids: randomIds,
    clock: systemClock,
  });
  return makeFrameActions({
    frames: stores.frames,
    files: stores.files,
    journal: stores.pickJournal,
    assets: stores.assets,
    projects: stores.projects,
    workspaces: stores.workspaces,
    trash,
    warn,
    bus,
    clock: systemClock,
    thumbsDir: previewCache.thumbsDir,
    previews: previewCache.encodes,
    session: stores.sessionPictures,
    bytes: stores.frameBytes,
    uploadAsset,
    lock: stores.frameLock,
    ids: randomIds,
    relocation: {
      ...relocation,
      turns: stores.turns,
      framesInUse: makeFramesInUse({ jobs: stores.jobs }),
      keeps: makeKeepJournal(stores.meta),
      warn,
      short: shortNameIn(adapters),
      // a kept frame's refs enter a normal project
      uploadAsset,
    },
  });
};

/** A root judged for `projects.add`, `projects.relocate` and `workspaces.setStorage` stays out of the engine home the studio started with too (its engines' root when it lies in one). */
const rootOptionsOf = ({ config, layout }: Pick<RouterContext, 'config' | 'layout'>) => ({
  also: [{ path: engineFolderShownOf(config, layout), what: "the engine's folder" }],
});

/** What `projects.add` reads of the router's context. */
export type AddProjectContext = Pick<
  RouterContext,
  'config' | 'layout' | 'stores' | 'bus' | 'settings'
>;

/** `projects.add` over the stores, inside no guard: its caller holds the gallery-move guard (a project added during a move would stay in the old folder). */
const unguardedAddProject = (context: AddProjectContext): AddProject => {
  const { layout, stores, bus, settings } = context;
  const rootOptions = rootOptionsOf(context);
  return makeAddProject({
    projects: stores.projects,
    workspaces: stores.workspaces,
    ids: randomIds,
    clock: systemClock,
    bus,
    // Built per call: `settings.set` may have added a model folder since.
    outputRootPolicy: (root) => buildOutputRootPolicy(settings.config(), layout, rootOptions)(root),
    gallery: () => galleryFolder(settings.config()),
    occupied: isFolderOccupied,
  });
};

/**
 * The rule that a normal workspace always holds a project, over the stores and inside no guard: its callers (`projects.delete`,
 * `workspaces.add`, `workspaces.moveProject`) hold the gallery-move guard themselves.
 */
export const buildEnsureCollection = (context: AddProjectContext): EnsureCollection =>
  makeEnsureCollection({
    projects: context.stores.projects,
    workspaces: context.stores.workspaces,
    addProject: unguardedAddProject(context),
  });

/**
 * `projects.list | add | rename | pin | order | contents | delete | undelete | relocate`. The add, the delete and the relocate run inside the gallery-move guard. The delete
 * closes the project under the import lock (`quiet`), then either `purgeProject` (`purge`, `ifEmpty`: the frame actions' lock, no nested
 * guard) removes the files and the repository the rows, or `trashProject` sends the frames to the trash and the project becomes a soft
 * tombstone that `undelete` brings back. Busy means a job of the project is queued, waiting or
 * running. `relocate` runs inside the same guard, under the import lock and then the frame actions' lock.
 */
export const buildProjects = (
  context: RouterContext,
  importLock: ImportLock,
  frameActions: ReturnType<typeof makeFrameActions>,
): ProjectRoutes => {
  const { layout, stores, bus, galleryMove, settings, warn } = context;
  const { projects, jobs, projectActivity, workspaces } = stores;
  const rootOptions = rootOptionsOf(context);
  const isBusy = projectIsBusy(jobs);
  const { deleteProject, undeleteProject } = buildProjectDelete(
    context,
    importLock,
    frameActions,
    buildEnsureCollection(context),
  );
  const relocateProject = makeRelocateProject({
    projects,
    workspaces,
    gallery: () => galleryFolder(settings.config()),
    store: stores.gallery,
    files: stores.files,
    exists: existsSync,
    bus,
    busy: isBusy,
    // Built per call: `settings.set` may have added a model folder or moved the gallery since.
    judge: (root) => buildOutputRootJudge(settings.config(), layout, rootOptions)(root),
    trash: () => galleryTrashFolder(settings.config()),
    locked: (projectId, work) => importLock.run(projectId, () => frameActions.exclusive(work)),
    warn,
  });
  const addProject = unguardedAddProject(context);
  return {
    listProjects: makeListProjects({
      projects,
      activity: projectActivity,
      workspaces,
      folders: stores.folders,
    }),
    // guarded: a project added during a move would take its output root in the old gallery and stay behind
    addProject: (input) => galleryMove.guard(() => addProject(input)),
    renameProject: makeRenameProject({ projects, workspaces, bus }),
    pinProject: makePinProject({ projects, clock: systemClock, bus }),
    orderProject: makeOrderProject({ projects, clock: systemClock, bus }),
    projectContents: makeProjectContents({
      projects,
      activity: projectActivity,
      refs: (project) => ownRefCount(stores.assets, project),
      texts: (project) => projectTextCount(stores.presets, project.id),
    }),
    deleteProject: (input) => galleryMove.guard(() => deleteProject(input)),
    undeleteProject: (input) => galleryMove.guard(() => undeleteProject(input)),
    relocateProject: (input) => galleryMove.guard(() => relocateProject(input)),
  };
};

/**
 * How long ending the anonymous session waits for its cancelled jobs to stop: a running one ends once its engine has
 * dropped the prompt (ComfyUI's cancel budget), plus room for the job's own last write. While the studio stops nothing is
 * waited for (the queue is stopped and the engines are down by then): the purge's forget step removes what such a job left
 * in the engine's folders.
 */
const SESSION_JOBS_STOP_MS = COMFY_CANCEL_WAIT_MS + 5_000;

/** The judge of a workspace's place, asked per call: `settings.set` may have added a model folder or moved the gallery since. */
const placeJudge =
  (context: Pick<RouterContext, 'settings' | 'layout'> & Parameters<typeof rootOptionsOf>[0]) =>
  (root: string) =>
    driveRefusal(root, 'the place') ??
    notAFolderRefusal(root, 'the place') ??
    buildOutputRootJudge(context.settings.config(), context.layout, rootOptionsOf(context))(root);

/**
 * `workspaces.add` and `workspaces.moveProject`: both may leave a workspace needing its empty project, and that project is a writer of
 * the gallery, so each runs inside the gallery-move guard. The move of a workspace delete is another instance, without it.
 */
const guardedWorkspaceActs = (
  context: Pick<RouterContext, 'galleryMove'> & AddProjectContext,
  deps: Parameters<typeof makeMoveProject>[0],
  gallery: () => string,
): Pick<WorkspaceRoutes, 'addWorkspace' | 'moveProject'> => {
  const ensureCollection = buildEnsureCollection(context);
  const addWorkspace = makeAddWorkspace({ ...deps, gallery, ensureCollection });
  const moveOut = makeMoveProject({ ...deps, ensureCollection });
  return {
    addWorkspace: (input) => context.galleryMove.guard(() => addWorkspace(input)),
    moveProject: (input) => context.galleryMove.guard(() => moveOut(input)),
  };
};

/**
 * What the session's end makes the engines forget: each engine's pictures and inputs, and llama-server's slot, which keeps the
 * last call's prompt in its memory and outlives the studio (it forgets it without a restart).
 */
const forgetEngineMemory = async (
  setup: RouterContext['setup'],
  llm: Pick<RouterContext['llm'], 'eraseSlots'>,
): Promise<void> => {
  for (const { engine } of setup.registry.all()) {
    await engine.forgetAll?.();
  }
  await llm.eraseSlots();
};

/**
 * What `workspaces.contents` counts, from the stores: the projects with their frames, references and saved texts, and the workspace's
 * «добірки» and board notes.
 */
const workspaceHoldings = (stores: RouterContext['stores']) => ({
  workspaces: stores.workspaces,
  projects: stores.projects,
  activity: stores.projectActivity,
  refs: (project: Project) => ownRefCount(stores.assets, project),
  texts: (project: Project) => projectTextCount(stores.presets, project.id),
  ...workspaceKeeps(stores),
});

/**
 * `workspaces.list | order | add | rename | setLook | setStorage | contents | delete | moveProject`, the look picker's `looks.materialIcons` and `anonymous.start | status | end`
 * the groups of projects above them, and the session that leaves nothing. The session's project goes through
 * `deleteProject`, the same removal as `projects.delete`.
 */
export const buildWorkspaces = (
  context: Pick<
    RouterContext,
    | 'stores'
    | 'bus'
    | 'scheduler'
    | 'stopping'
    | 'config'
    | 'layout'
    | 'setup'
    | 'adapters'
    | 'onForgetFailed'
    | 'galleryMove'
    | 'settings'
    | 'llm'
    | 'material'
  >,
  projectRoutes: Pick<ProjectRoutes, 'addProject' | 'deleteProject'>,
  importLock: ImportLock,
  frameActions: ReturnType<typeof makeFrameActions>,
): WorkspaceRoutes & LooksRoutes => {
  const { stores, bus, config, scheduler, stopping, setup, adapters, onForgetFailed } = context;
  const deps = {
    workspaces: stores.workspaces,
    projects: stores.projects,
    ids: randomIds,
    clock: systemClock,
    bus,
  };
  const gallery = () => galleryFolder(context.settings.config());
  const moveProject = makeMoveProject(deps);
  const guarded = guardedWorkspaceActs(context, deps, gallery);
  return {
    looks: wireMaterialIcons(config.dataDir, stores.workspaces, context.material),
    listWorkspaces: makeListWorkspaces(deps),
    addWorkspace: guarded.addWorkspace,
    renameWorkspace: makeRenameWorkspace(deps),
    setWorkspaceLook: makeSetWorkspaceLook(deps),
    setWorkspaceStorage: makeSetWorkspaceStorage({
      ...deps,
      judge: placeJudge(context),
    }),
    workspaceContents: makeWorkspaceContents({
      ...workspaceHoldings(stores),
      gallery: () => galleryFolder(context.settings.config()),
    }),
    orderWorkspace: makeOrderWorkspace(deps),
    deleteWorkspace: buildWorkspaceDelete(
      context,
      { addProject: projectRoutes.addProject, importLock, frameActions },
      moveProject,
    ),
    moveProject: guarded.moveProject,
    anonymous: makeAnonymousSession({
      ...deps,
      database: stores.session,
      key: stores.sessionKey,
      folders: makeSessionFolders(config.dataDir),
      traces: stores.sessionTraces,
      deleteProject: projectRoutes.deleteProject,
      stopJobs: makeStopProjectJobs({
        jobs: stores.jobs,
        scheduler,
        bus,
        timers: systemTimers,
        waitMs: () => (stopping.aborted ? 0 : SESSION_JOBS_STOP_MS),
      }),
      forgetJobs: (projectId) =>
        forgetProjectJobs(
          { jobs: stores.jobs, adapters, engines: setup.registry, onFailed: onForgetFailed },
          projectId,
        ),
      forgetEngineMemory: () => forgetEngineMemory(setup, context.llm),
      unsaved: (projectId) => stores.projectActivity.activeFrames(projectId),
    }),
  };
};

/**
 * The ways a picture enters a project: `assets.import` (a PC path), `assets.upload` (bytes) and
 * `frames.import` (bytes, as frames), over the stores. Not yet guarded: the router wraps them in the gallery-move
 * guard, and the first two in `importLock` too; `frames.import` takes `importLock` itself.
 */
export const buildImports = (
  { stores, bus }: Pick<RouterContext, 'stores' | 'bus'>,
  ensureThread: ReturnType<typeof makeEnsureThread>,
  importLock: ImportLock,
) => {
  const { projects, threads, turns, frames, assets, files } = stores;
  const base = { projects, ids: randomIds, clock: systemClock, session: stores.sessionPictures };
  return {
    importAsset: makeImportAsset({ assets, files, ...base }),
    uploadAsset: makeUploadAsset({ assets, files, ...base }),
    importFrames: makeImportFrames({
      ...base,
      frames,
      files,
      turns,
      threads,
      ensureThread,
      bus,
      lock: importLock,
    }),
  };
};

/** `turns.sheet`: a turn's contact sheet, composed with sharp in memory and handed to the caller (the studio keeps none). */
export const buildTurnSheet = ({ stores }: Pick<RouterContext, 'stores'>): TurnSheet =>
  makeTurnSheet({
    turns: stores.turns,
    frames: stores.frames,
    projects: stores.projects,
    workspaces: stores.workspaces,
    sheets: makeContactSheets(),
  });

/** `frames.reveal`: Explorer with the frame's file selected; a frame of the anonymous session is refused. */
export const buildReveal = ({
  stores,
  revealer,
}: Pick<RouterContext, 'stores' | 'revealer'>): RevealFrame =>
  makeRevealFrame({
    getFrame: makeGetFrame({ frames: stores.frames }),
    revealer,
    projects: stores.projects,
    workspaces: stores.workspaces,
  });

/** `frames.dragFile`: the file the shell's OS drag hands out; a frame of the anonymous session is written plain under `S/drag`. */
export const buildDragFile = ({
  stores,
  adapters,
}: Pick<RouterContext, 'stores' | 'adapters'>): DragFile =>
  makeDragFile({
    getFrame: makeGetFrame({ frames: stores.frames }),
    projects: stores.projects,
    session: stores.sessionPictures,
    files: stores.files,
    names: {
      frames: stores.frames,
      short: shortNameIn(adapters),
    },
  });

/** `system.shutdown`: a stop purges the anonymous session, so it is refused while one that holds a frame lives, unless forced. */
export const buildShutdown =
  ({
    stores,
    shutdown,
    updating,
  }: Pick<RouterContext, 'stores' | 'shutdown' | 'updating'>): RouterDeps['shutdown'] =>
  async (input) => {
    // another copy's ask is never forced: it stops the studio only at rest
    refuseStopInSession(
      {
        workspaces: stores.workspaces,
        projects: stores.projects,
        unsaved: (projectId) => stores.projectActivity.activeFrames(projectId),
      },
      input?.force === true && input.reason === undefined,
    );
    if (input?.reason !== undefined) {
      await updating.makeWay(input.reason);
    }
    return shutdown(input?.reason);
  };
