import { pathPairFromWindows, sameFolder, workspaceFolder } from '@onart/contracts';

import { conflictRefusal } from '../../system/index.ts';
import { isWithinFolder } from '../domain/gallery-paths.ts';
import { overlapRefusal, refusedFolder } from '../domain/output-root-policy.ts';
import { requireWorkspace } from './require-workspace.ts';

import type { EventBus } from '../../events/index.ts';
import type { OutputRootJudge } from '../domain/output-root-policy.ts';
import type { ProjectRepository, WorkspaceRepository } from './ports.ts';
import type { Project, Workspace, WorkspaceSetStorageInput } from '@onart/contracts';

/** Answers `workspaces.setStorage`. */
export type SetWorkspaceStorage = (input: WorkspaceSetStorageInput) => Promise<Workspace>;

/** What the workspaces' folder rule reads: the other workspaces and the projects (live and tombstones) in the gallery. */
export interface FolderRuleDeps {
  workspaces: Pick<WorkspaceRepository, 'list'>;
  projects: Pick<ProjectRepository, 'list' | 'listTombstones'>;
  /** The gallery folder in force, read at each call. */
  gallery: () => string;
}

/** Every project the studio knows: the live ones and the deleted ones waiting for their trash (their root may not exist on disk yet). */
export const projectsWithTombstones = (
  projects: Pick<ProjectRepository, 'list' | 'listTombstones'>,
): Project[] => [...projects.list(), ...projects.listTombstones().map(({ project }) => project)];

/** The first segment of `path` below `folder`, lower case; `undefined` when `path` is not below it. */
const firstBelow = (path: string, folder: string): string | undefined => {
  if (!isWithinFolder(path, folder)) {
    return undefined;
  }
  const rest = path.replaceAll('/', '\\').slice(folder.replace(/[\\/]+$/, '').length);
  return rest
    .split('\\')
    .find((segment) => segment !== '')
    ?.toLowerCase();
};

/**
 * The default folder a new workspace called `name` gets inside the gallery: its slug, else the first free `-2`, `-3` …
 * among the other workspaces' folders and the folders the projects (a tombstone's too) already have in the gallery in force, so
 * the default place never lies in a project's root.
 */
export const freeWorkspaceFolder = (
  { workspaces, projects, gallery }: FolderRuleDeps,
  name: string,
): string => {
  const taken = new Set<string>();
  for (const workspace of workspaces.list()) {
    if (workspace.folder !== null) {
      taken.add(workspace.folder.toLowerCase());
    }
  }
  for (const { outputRoot } of projectsWithTombstones(projects)) {
    const folder = firstBelow(outputRoot.win, gallery());
    if (folder !== undefined) {
      taken.add(folder);
    }
  }
  return workspaceFolder(name, taken);
};

/**
 * Builds the start step that gives each normal workspace without a default folder one by the same rule as `workspaces.add`
 * (SQL cannot transliterate, so no migration can); the anonymous session gets none. Run on every start, it changes nothing once
 * every workspace has its folder. Returns how many it gave.
 */
export const makeEnsureWorkspaceFolders =
  (deps: FolderRuleDeps & { workspaces: WorkspaceRepository }) => (): number => {
    let given = 0;
    for (const workspace of deps.workspaces.list()) {
      if (workspace.kind === 'normal' && workspace.folder === null) {
        deps.workspaces.setFolder(workspace.id, freeWorkspaceFolder(deps, workspace.name));
        given += 1;
      }
    }
    return given;
  };

/** What `makeSetWorkspaceStorage` needs. */
export interface SetWorkspaceStorageDeps {
  workspaces: WorkspaceRepository;
  projects: Pick<ProjectRepository, 'list'>;
  /** Gets `workspace.changed`. */
  bus: EventBus;
  /** Judges the folder like an output root: why it is refused, or undefined. */
  judge: OutputRootJudge;
}

/**
 * Builds `workspaces.setStorage`: the folder where the workspace's new projects are made, or `null` for the default.
 * Projects it already has stay where they are. The folder passes the judge (the gallery's trash is among what it refuses) and
 * may hold project roots but not lie in a live project's root. The same place answers the workspace and sends nothing.
 * @throws {AppError} `NOT_FOUND` for an unknown workspace; `CONFLICT` (`anonymous`) for the session's; `INVALID_INPUT`
 * (`details.reason`: the judge's, or `overlap`).
 */
export const makeSetWorkspaceStorage =
  ({ workspaces, projects, bus, judge }: SetWorkspaceStorageDeps): SetWorkspaceStorage =>
  (input) =>
    Promise.try(() => {
      const workspace = requireWorkspace(workspaces, input.id);
      if (workspace.kind === 'anonymous') {
        throw conflictRefusal('anonymous', 'The anonymous session has no storage place');
      }
      const { root } = input;
      const current = workspace.storageRoot?.win;
      if (
        root === null ? current === undefined : current !== undefined && sameFolder(current, root)
      ) {
        return workspace;
      }
      if (root !== null) {
        const refusal = judge(root);
        if (refusal !== undefined) {
          throw refusedFolder(refusal, 'root');
        }
        const owner = projects
          .list()
          .map((project) => project.outputRoot.win)
          .find((one) => isWithinFolder(root, one));
        if (owner !== undefined) {
          throw overlapRefusal(root, owner, 'root');
        }
      }
      const storageRoot = root === null ? null : pathPairFromWindows(root);
      workspaces.setStorage(workspace.id, storageRoot);
      bus.publish({ type: 'workspace.changed', data: { id: workspace.id } });
      return { ...workspace, storageRoot };
    });
