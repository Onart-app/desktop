import {
  ANONYMOUS_PROJECT_NAME,
  ANONYMOUS_PROJECT_SLUG,
  ANONYMOUS_WORKSPACE_NAME,
} from '@onart/contracts';

import { makeSerialLane } from '../../processes/index.ts';
import { conflictRefusal } from '../../system/index.ts';
import { buildProject } from '../domain/project.ts';
import { lastPlace, liveProjectsOf } from './workspaces.ts';

import type { EventBus } from '../../events/index.ts';
import type { Clock, IdGen } from '../../system/index.ts';
import type { DeleteProject } from './delete-project.ts';
import type {
  ProjectRepository,
  SessionDatabase,
  SessionFolders,
  SessionKey,
  SessionTraces,
  WorkspaceRepository,
} from './ports.ts';
import type {
  AnonymousEnded,
  AnonymousEndInput,
  AnonymousSession as LiveSession,
  AnonymousStatus,
  ProjectId,
  Workspace,
} from '@onart/contracts';

/** What `makeAnonymousSession` needs. */
export interface AnonymousSessionDeps {
  workspaces: WorkspaceRepository;
  projects: ProjectRepository;
  ids: IdGen;
  clock: Clock;
  /** Gets `workspace.changed` (with the session's `workspaceId`) and `project.created`. */
  bus: EventBus;
  /** The session's own database: opened by a start, closed by the purge once the session's rows are removed. */
  database: SessionDatabase;
  /** The key of the session's pictures: made beside the database's opening, forgotten beside its closing. */
  key: SessionKey;
  folders: SessionFolders;
  traces: SessionTraces;
  /** The existing project removal (`projects.delete`): the only way the session's rows and files go. */
  deleteProject: DeleteProject;
  /**
   * Cancels the project's queued and running jobs and resolves once none of them waits or runs (the lane is free of them).
   * @throws {AppError} `CONFLICT` (`busy`) when they do not end in time.
   */
  stopJobs: (projectId: ProjectId) => Promise<void>;
  /**
   * Makes the engines forget every job of the project, in any state (`forgetProjectJobs`): what a job left in an engine's
   * folders when no finished run forgot it. Runs after `stopJobs`, while the job rows still exist.
   * @throws When a job's forget failed: the purge stops there and keeps the rows for its retry.
   */
  forgetJobs: (projectId: ProjectId) => Promise<void>;
  /**
   * Makes every engine drop what it kept in memory for the session (`Engine.forgetAll`): pictures not yet taken and stashed
   * inputs, also those of a job whose own forget failed. Runs after the project's jobs are stopped and forgotten, before the
   * project goes.
   * @throws When an engine's drop failed: the purge stops there (the project, the database and the key stay) and a later end retries.
   */
  forgetEngineMemory: () => Promise<void>;
  /** How many active frames the project holds: what an end deletes for good. */
  unsaved: (projectId: ProjectId) => number;
}

/** The anonymous session's use cases: `anonymous.start | status | end` and the purge the studio runs at start and stop. */
export interface AnonymousSessions {
  /** Answers `anonymous.start`: the live session, or a new one. */
  readonly start: () => Promise<LiveSession>;
  /** Answers `anonymous.status`. */
  readonly status: () => Promise<AnonymousStatus>;
  /**
   * Answers `anonymous.end`: the purge, unless frames remain and `discard` is false.
   * @throws {AppError} `CONFLICT` (`details.reason: 'unsaved'`, `unsaved`) in that case.
   */
  readonly end: (input: AnonymousEndInput) => Promise<AnonymousEnded>;
  /**
   * Purges every anonymous workspace and every folder under `<dataDir>/anonymous/` without asking (studio stop, and start
   * after a crash): each project's jobs stopped and forgotten, the engines' memory for sessions dropped, the project removed;
   * then the session's database closed, its key forgotten and the folders removed. Idempotent; returns whether anything was there.
   * @throws When an engine's forget or drop failed (the project, database and key stay for a retry), or a folder could not go.
   */
  readonly purge: () => Promise<boolean>;
}

const sessionOf = (workspaces: Pick<WorkspaceRepository, 'list'>): Workspace | undefined =>
  workspaces.list().find((workspace) => workspace.kind === 'anonymous');

/** The active frames of the workspace's projects: what an end deletes for good. */
const unsavedOf = (
  deps: Pick<AnonymousSessionDeps, 'projects' | 'unsaved'>,
  workspace: Workspace,
): number =>
  liveProjectsOf(deps.projects, workspace).reduce(
    (sum, project) => sum + deps.unsaved(project.id),
    0,
  );

/** A new anonymous workspace, last in the order, inserted. */
const newWorkspace = ({ workspaces, ids, clock }: AnonymousSessionDeps): Workspace => {
  const workspace: Workspace = {
    id: ids.next('workspace'),
    name: ANONYMOUS_WORKSPACE_NAME,
    kind: 'anonymous',
    position: lastPlace(workspaces.list()),
    createdAt: clock.now().toISOString(),
    icon: null,
    color: null,
    folder: null,
    storageRoot: null,
  };
  workspaces.insert(workspace);
  return workspace;
};

/**
 * Opens the session: its database and key first, so its rows and pictures are written to them, then its workspace (`held`, a
 * row a failed start left without its project, else a new one) and its one project «Сеанс» under `S/frames`.
 */
const open = (deps: AnonymousSessionDeps, held?: Workspace): LiveSession => {
  const { projects, ids, clock, bus } = deps;
  deps.database.open();
  deps.key.open();
  const workspace = held ?? newWorkspace(deps);
  const createdAt = clock.now().toISOString();
  const project = buildProject({
    id: ids.next('project'),
    slug: ANONYMOUS_PROJECT_SLUG,
    name: ANONYMOUS_PROJECT_NAME,
    workspaceId: workspace.id,
    outputRoot: deps.folders.framesRoot(workspace.id),
    createdAt,
  });
  projects.insert(project);
  bus.publish({
    type: 'workspace.changed',
    workspaceId: workspace.id,
    data: { id: workspace.id },
  });
  bus.publish({ type: 'project.created', data: project });
  return { workspaceId: workspace.id, projectId: project.id };
};

/**
 * One workspace's purge: each of its projects has its jobs stopped, their traces in the engines forgotten, the
 * engines' memory for sessions dropped, and goes through the project removal; then the workspace row, `workspace.changed` (with its id: the user's clients only), and
 * every stored event of the workspace.
 */
const purgeWorkspace = async (deps: AnonymousSessionDeps, workspace: Workspace): Promise<void> => {
  for (const project of liveProjectsOf(deps.projects, workspace)) {
    await deps.stopJobs(project.id);
    await deps.forgetJobs(project.id);
    await deps.forgetEngineMemory();
    await deps.deleteProject({ id: project.id, purge: true });
  }
  deps.workspaces.remove(workspace.id);
  deps.bus.publish({
    type: 'workspace.changed',
    workspaceId: workspace.id,
    data: { id: workspace.id },
  });
  deps.traces.forgetEvents(workspace.id);
};

/**
 * Refuses a stop of the studio while the anonymous session holds a frame, unless `force`: a stop purges the frames the user
 * has not kept, so only his own quit, or a caller that says so, may stop it then. A session with no frame holds nothing to
 * keep, and the stop ends it.
 * @throws {AppError} `CONFLICT` (`details.reason: 'anonymous'`).
 */
export const refuseStopInSession = (
  deps: Pick<AnonymousSessionDeps, 'workspaces' | 'projects' | 'unsaved'>,
  force: boolean,
): void => {
  const live = sessionOf(deps.workspaces);
  if (!force && live !== undefined && unsavedOf(deps, live) > 0) {
    throw conflictRefusal(
      'anonymous',
      'An anonymous session is open: stopping the studio would delete its frames. End the session first, or force the stop',
    );
  }
};

/**
 * Removes every session folder. By then the rows and the key are gone, so a folder that will not go (a file another program
 * holds) is its own refusal: the session is over and only the folder stays for the next end or start.
 * @throws {AppError} `CONFLICT` (`details.reason: 'folder'`).
 */
const removeFolders = async (folders: SessionFolders): Promise<number> => {
  try {
    return await folders.removeAll();
  } catch (error) {
    throw conflictRefusal(
      'folder',
      'The anonymous session ended, but its folder could not be removed; the next end or start of the studio tries again',
      {},
      error,
    );
  }
};

/**
 * Builds the anonymous session. A session is a workspace of kind `anonymous` (at most one)
 * holding one project «Сеанс» with the reserved slug, its root under `<dataDir>/anonymous/<workspaceId>/`. Start, end and
 * purge run one at a time, so a start never lands in the middle of a purge.

 * The purge acts only on workspaces of kind `anonymous`: their projects are removed through `deleteProject` (rows, files and
 * previews), then the workspace and its events; then the session's database closes (whatever it held is gone), the key
 * is forgotten (a container left on disk can never be opened again) and every folder under `<dataDir>/anonymous/` goes, and the write-ahead log of `studio.db` is checkpointed so no copy of a
 * row an older build left stays in it (also when a folder could not go: the `CONFLICT` `folder` refusal is thrown after, and an
 * `end` that finds no session tries the folders again).
 * A start that finds an anonymous workspace while the session's database is closed (an older build's, in `studio.db`, left by
 * a failed start-up purge) purges it first, and is refused with the purge's error when that fails.
 * A forget that fails stops the purge before its project goes: the job rows, the workspace, the database and `S` stay (the
 * rows are the only record of what the engine still holds), the error is thrown, and the next end, stop or start purges again.
 */
export const makeAnonymousSession = (deps: AnonymousSessionDeps): AnonymousSessions => {
  const lane = makeSerialLane();
  const purge = async (): Promise<boolean> => {
    const sessions = deps.workspaces.list().filter((workspace) => workspace.kind === 'anonymous');
    let folders = 0;
    try {
      for (const workspace of sessions) {
        await purgeWorkspace(deps, workspace);
      }
      deps.database.close();
      // the key goes with the rows: a container left on disk (a folder that would not go) can never be opened again
      deps.key.close();
      folders = await removeFolders(deps.folders);
    } finally {
      // the rows are gone even when a folder could not go (EBUSY): their copies leave the write-ahead log either way
      if (sessions.length > 0 || folders > 0) {
        await deps.traces.checkpoint();
      }
    }
    return sessions.length > 0 || folders > 0;
  };
  return {
    start: () =>
      lane.run(async () => {
        if (!deps.database.isOpen && sessionOf(deps.workspaces) !== undefined) {
          // no session row lives in a closed database: this workspace is in studio.db, left by an older build whose start-up
          // purge failed; it is purged now, or the start is refused with the purge's error (nothing would reach memory)
          await purge();
        }
        const live = sessionOf(deps.workspaces);
        const project = live === undefined ? undefined : liveProjectsOf(deps.projects, live)[0];
        return live !== undefined && project !== undefined
          ? { workspaceId: live.id, projectId: project.id }
          : open(deps, live);
      }),
    status: () =>
      Promise.try(() => {
        const live = sessionOf(deps.workspaces);
        if (live === undefined) {
          return { active: false, unsaved: 0 };
        }
        return { active: true, workspaceId: live.id, unsaved: unsavedOf(deps, live) };
      }),
    end: ({ discard }) =>
      lane.run(async () => {
        const live = sessionOf(deps.workspaces);
        if (live === undefined) {
          // an end whose folder would not go left only that folder: the purge is idempotent and tries it again
          return { ended: await purge() };
        }
        const unsaved = unsavedOf(deps, live);
        if (unsaved > 0 && !discard) {
          throw conflictRefusal(
            'unsaved',
            `${String(unsaved)} frame(s) of the anonymous session are not kept`,
            { unsaved },
          );
        }
        await purge();
        return { ended: true };
      }),
    purge: () => lane.run(purge),
  };
};
