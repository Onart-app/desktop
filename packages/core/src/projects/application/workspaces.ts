import { anchorOf, AppError, freeName, placementOf, sameName } from '@onart/contracts';

import { conflictRefusal, placeBlock } from '../../system/index.ts';
import { anonymousWorkspaceIds, firstNormalWorkspace } from '../domain/workspace.ts';
import { namedProjects } from './name-taken.ts';
import { requireProject } from './require-project.ts';
import { requireWorkspace, workspaceNotFound } from './require-workspace.ts';
import { freeWorkspaceFolder } from './workspace-storage.ts';

import type { EventBus } from '../../events/index.ts';
import type { Clock, IdGen } from '../../system/index.ts';
import type { EnsureCollection } from './ensure-collection.ts';
import type { ProjectRepository, Tombstone, WorkspaceRepository } from './ports.ts';
import type {
  Project,
  ProjectId,
  Workspace,
  WorkspaceAddInput,
  WorkspaceId,
  WorkspaceMoveProjectInput,
  WorkspaceOrderInput,
  WorkspaceRenameInput,
  WorkspaceSetLookInput,
} from '@onart/contracts';

/** Answers `workspaces.list`; `normalOnly` leaves out the anonymous session (what an agent may see). */
export type ListWorkspaces = (filter?: { normalOnly?: boolean }) => Promise<Workspace[]>;
/** Answers `workspaces.add`. */
export type AddWorkspace = (input: WorkspaceAddInput) => Promise<Workspace>;
/** Answers `workspaces.order`. */
export type OrderWorkspace = (input: WorkspaceOrderInput) => Promise<Workspace>;
/** Answers `workspaces.rename`. */
export type RenameWorkspace = (input: WorkspaceRenameInput) => Promise<Workspace>;
/** Answers `workspaces.setLook`. */
export type SetWorkspaceLook = (input: WorkspaceSetLookInput) => Promise<Workspace>;
/** Answers the removal of an emptied workspace: the last step of every `workspaces.delete`. */
export type RemoveWorkspace = (input: { id: WorkspaceId }) => Promise<{ id: WorkspaceId }>;
/** Answers `workspaces.moveProject`. */
export type MoveProject = (input: WorkspaceMoveProjectInput) => Promise<Project>;

/**
 * What the workspace use cases need. `workspace.changed` carries no `workspaceId` (the workspaces are normal, and one that
 * is deleted must still reach an agent's stream, whose filter hides what names a workspace that is not a normal one).
 */
export interface WorkspaceDeps {
  workspaces: WorkspaceRepository;
  projects: ProjectRepository;
  ids: IdGen;
  clock: Clock;
  /** Gets `workspace.changed` and `project.updated`. */
  bus: EventBus;
}

/** What `workspaces.add` needs besides the common deps: the gallery in force, where the new workspace's default folder lies. */
export interface AddWorkspaceDeps extends WorkspaceDeps {
  /** The gallery folder in force, read at each call. */
  gallery: () => string;
  /** Gives the new workspace its first, empty project: a workspace always holds one. */
  ensureCollection: EnsureCollection;
}

/** What `workspaces.moveProject` needs besides the common deps. */
export interface MoveProjectDeps extends WorkspaceDeps {
  /**
   * Gives the workspace the project left its first, empty project when that was its last. Left out by a caller that empties a
   * workspace to delete it (the workspace delete moves its projects out one by one).
   */
  ensureCollection?: EnsureCollection;
}

const anonymousRefusal = (workspace: Workspace, what: string) =>
  conflictRefusal('anonymous', `${what} the anonymous session "${workspace.name}" is not allowed`);

const assertNameFree = (
  workspaces: WorkspaceRepository,
  name: string,
  except?: Workspace['id'],
): void => {
  // the session's workspace is left out: a refusal that came and went with it would tell an agent the session lives
  const taken = workspaces
    .list()
    .some((other) => other.id !== except && other.kind === 'normal' && sameName(other.name, name));
  if (taken) {
    throw conflictRefusal('name-taken', `A workspace named "${name}" already exists`);
  }
};

/**
 * The place a workspace takes to stand last in the user's order: one below the lowest of `workspaces` (the order runs from the highest
 * position; the first of an empty order is 0). The lowest of every workspace counts (the session's too), so a place is never taken twice and it can be negative.
 */
export const lastPlace = (workspaces: readonly Pick<Workspace, 'position'>[]): number =>
  workspaces.length === 0 ? 0 : Math.min(...workspaces.map((other) => other.position)) - 1;

/** Builds `workspaces.list`: the workspaces in the user's order (highest position first), the anonymous one only unless `normalOnly`. */
export const makeListWorkspaces =
  ({ workspaces }: Pick<WorkspaceDeps, 'workspaces'>): ListWorkspaces =>
  (filter) =>
    Promise.try(() => {
      const hidden =
        filter?.normalOnly === true ? anonymousWorkspaceIds(workspaces.list()) : new Set();
      return workspaces.list().filter((workspace) => !hidden.has(workspace.id));
    });

/**
 * Builds `workspaces.add`: a normal workspace, last in the order, with its default folder in the gallery: its name as a
 * slug, kept when the workspace is renamed. It starts with an empty project (`ensureCollection`).
 * @throws {AppError} `CONFLICT` (`details.reason: 'name-taken'`) for a name another workspace has, in any letter case.
 */
export const makeAddWorkspace =
  (deps: AddWorkspaceDeps): AddWorkspace =>
  (input) =>
    Promise.try(async () => {
      const { workspaces, ids, clock, bus } = deps;
      assertNameFree(workspaces, input.name);
      const workspace: Workspace = {
        id: ids.next('workspace'),
        name: input.name,
        kind: 'normal',
        position: lastPlace(workspaces.list()),
        createdAt: clock.now().toISOString(),
        icon: null,
        color: null,
        folder: freeWorkspaceFolder(deps, input.name),
        storageRoot: null,
      };
      workspaces.insert(workspace);
      bus.publish({ type: 'workspace.changed', data: { id: workspace.id } });
      await deps.ensureCollection(workspace.id);
      return workspace;
    });

/** The user's own workspace `id`: the anonymous session is not found, as it is for every call an agent makes on it. */
const requireNormal = (workspaces: WorkspaceRepository, id: WorkspaceId): Workspace => {
  const workspace = requireWorkspace(workspaces, id);
  if (workspace.kind === 'anonymous') {
    throw workspaceNotFound(id);
  }
  return workspace;
};

/**
 * Builds `workspaces.order`: puts a workspace first or last in the user's own order, or before / after another of his
 * workspaces (`placeBlock` over his normal workspaces, highest position first). A workspace already where it was asked to be answers
 * itself and sends nothing; a change publishes `workspace.changed`.
 * @throws {AppError} `NOT_FOUND` for an unknown workspace or anchor and for the anonymous session's; `INVALID_INPUT` for an anchor
 * that is the workspace itself.
 */
export const makeOrderWorkspace =
  ({ workspaces, bus }: Pick<WorkspaceDeps, 'workspaces' | 'bus'>): OrderWorkspace =>
  (input) =>
    Promise.try(() => {
      const workspace = requireNormal(workspaces, input.id);
      const placement = placementOf(input);
      const anchor = anchorOf(placement);
      if (anchor !== undefined) {
        requireNormal(workspaces, anchor);
      }
      const rows = workspaces
        .list()
        .filter((other) => other.kind === 'normal')
        .map((other) => ({ id: other.id, position: other.position }));
      const writes = placeBlock(rows, [workspace.id], placement);
      if (writes.length === 0) {
        return workspace;
      }
      workspaces.setPositions(writes);
      bus.publish({ type: 'workspace.changed', data: { id: workspace.id } });
      return requireWorkspace(workspaces, workspace.id);
    });

/**
 * Builds `workspaces.rename`: the same name answers the workspace and sends nothing.
 * @throws {AppError} `NOT_FOUND` for an unknown workspace; `CONFLICT` (`name-taken`) for a name another has, (`anonymous`)
 * for the session's.
 */
export const makeRenameWorkspace =
  ({ workspaces, bus }: WorkspaceDeps): RenameWorkspace =>
  (input) =>
    Promise.try(() => {
      const workspace = requireWorkspace(workspaces, input.id);
      if (workspace.kind === 'anonymous') {
        throw anonymousRefusal(workspace, 'Renaming');
      }
      if (workspace.name === input.name) {
        return workspace;
      }
      assertNameFree(workspaces, input.name, workspace.id);
      workspaces.rename(workspace.id, input.name);
      bus.publish({ type: 'workspace.changed', data: { id: workspace.id } });
      return { ...workspace, name: input.name };
    });

/**
 * Builds `workspaces.setLook`: the icon and/or colour; a field left out stays, `null` is the default. The same look
 * answers the workspace and sends nothing.
 * @throws {AppError} `NOT_FOUND` for an unknown workspace; `CONFLICT` (`anonymous`) for the session's.
 */
export const makeSetWorkspaceLook =
  ({ workspaces, bus }: WorkspaceDeps): SetWorkspaceLook =>
  (input) =>
    Promise.try(() => {
      const workspace = requireWorkspace(workspaces, input.id);
      if (workspace.kind === 'anonymous') {
        throw anonymousRefusal(workspace, 'Restyling');
      }
      const look = {
        icon: input.icon === undefined ? workspace.icon : input.icon,
        color: input.color === undefined ? workspace.color : input.color,
      };
      if (look.icon === workspace.icon && look.color === workspace.color) {
        return workspace;
      }
      workspaces.setLook(workspace.id, look);
      bus.publish({ type: 'workspace.changed', data: { id: workspace.id } });
      return { ...workspace, ...look };
    });

/** The live projects of a workspace. */
export const liveProjectsOf = (
  projects: Pick<ProjectRepository, 'list'>,
  workspace: Workspace,
): Project[] => projects.list().filter((project) => project.workspaceId === workspace.id);

/** The tombstones of a workspace. */
export const tombstonesOf = (
  projects: Pick<ProjectRepository, 'listTombstones'>,
  workspace: Workspace,
): Tombstone[] =>
  projects.listTombstones().filter(({ project }) => project.workspaceId === workspace.id);

/**
 * Refuses a delete of the anonymous session's workspace (it ends through its own door) and of the last normal workspace.
 * @throws {AppError} `CONFLICT` with `details.reason` `anonymous` or `last`.
 */
export const refuseUndeletable = (
  workspaces: Pick<WorkspaceRepository, 'list'>,
  workspace: Workspace,
): void => {
  if (workspace.kind === 'anonymous') {
    throw anonymousRefusal(workspace, 'Deleting');
  }
  if (workspaces.list().filter((other) => other.kind === 'normal').length <= 1) {
    throw conflictRefusal('last', `"${workspace.name}" is the last workspace`);
  }
};

/**
 * Builds the removal of an emptied workspace, never the last one: the end of every `workspaces.delete`, and the whole of it
 * when no fate is asked for (only an empty workspace goes).
 * @throws {AppError} `NOT_FOUND` for an unknown workspace; `CONFLICT` with `details.reason` `anonymous` (the session ends
 * through its own door), `last`, or `not-empty` (`details.projects` are the slugs it still holds; `details.trashed` counts
 * the trashed frames of its deleted projects, which keep it too until they are restored elsewhere or purged).
 */
export const makeRemoveWorkspace =
  ({
    workspaces,
    projects,
    bus,
    endTombstone,
  }: Pick<WorkspaceDeps, 'workspaces' | 'projects' | 'bus'> & {
    /** Ends a tombstone with nothing left in the trash: its rows go, and the files a soft one still owes. */
    endTombstone: (id: ProjectId) => Promise<void>;
  }): RemoveWorkspace =>
  (input) =>
    Promise.try(async () => {
      const workspace = requireWorkspace(workspaces, input.id);
      refuseUndeletable(workspaces, workspace);
      const held = liveProjectsOf(projects, workspace);
      if (held.length > 0) {
        throw conflictRefusal('not-empty', `"${workspace.name}" still holds projects`, {
          projects: held.map((project) => project.slug),
        });
      }
      const tombstones = tombstonesOf(projects, workspace);
      const trashed = tombstones.reduce((sum, tombstone) => sum + tombstone.trashed, 0);
      if (trashed > 0) {
        throw conflictRefusal(
          'not-empty',
          `"${workspace.name}" still holds ${String(trashed)} trashed frame(s) of deleted projects`,
          { projects: [], trashed },
        );
      }
      // a tombstone with nothing left (a crash between its last frame and its end) would hold the workspace's row
      for (const { project } of tombstones) {
        await endTombstone(project.id);
      }
      workspaces.remove(workspace.id);
      bus.publish({ type: 'workspace.changed', data: { id: workspace.id } });
      return { id: workspace.id };
    });

/**
 * Builds `workspaces.moveProject`: the project's row moves to another normal workspace; its files stay and a running job runs
 * on; when that was the last project of its workspace, that workspace gets an empty one (`ensureCollection`). The workspace it is in already answers the project and sends nothing; otherwise `project.updated` goes out, and
 * `workspace.changed` of the target (the counts and the liked and trashed views of both workspaces change with it).
 * @throws {AppError} `NOT_FOUND` for an unknown project or workspace; `CONFLICT` (`reason: 'anonymous'`) into or out of the session.
 */
export const makeMoveProject =
  ({ workspaces, projects, bus, ensureCollection }: MoveProjectDeps): MoveProject =>
  (input) =>
    Promise.try(async () => {
      const project = requireProject(projects, input.projectId);
      const target = requireWorkspace(workspaces, input.workspaceId);
      const source = requireWorkspace(workspaces, project.workspaceId);
      for (const workspace of [source, target]) {
        if (workspace.kind === 'anonymous') {
          throw anonymousRefusal(workspace, 'Moving a project into or out of');
        }
      }
      if (source.id === target.id) {
        return project;
      }
      // a name is unique inside a workspace: one the target has already comes with the first free `name 2` (never a refusal, as an undelete)
      const name = freeName(
        namedProjects({ projects, workspaces }, target.id).map((one) => one.name),
        project.name,
      );
      projects.setWorkspace(project.id, target.id);
      if (name !== project.name) {
        projects.rename(project.id, name);
      }
      const moved: Project = { ...project, name, workspaceId: target.id };
      bus.publish({ type: 'project.updated', data: moved });
      bus.publish({ type: 'workspace.changed', data: { id: target.id } });
      await ensureCollection?.(source.id);
      return moved;
    });

/**
 * The workspace a project lands in when its caller names none: the first normal one.
 * @throws {AppError} `INTERNAL` when there is none (the migration makes one and `workspaces.delete` keeps it).
 */
export const defaultWorkspaceOf = (workspaces: Pick<WorkspaceRepository, 'list'>): Workspace => {
  const workspace = firstNormalWorkspace(workspaces.list());
  if (workspace === undefined) {
    throw new AppError('INTERNAL', 'The studio has no normal workspace');
  }
  return workspace;
};
