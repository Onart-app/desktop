import { AppError, newProjectRoot, workspacePlace } from '@onart/contracts';

import { conflictRefusal } from '../../system/index.ts';
import { isWithinFolder } from '../domain/gallery-paths.ts';
import { buildProject } from '../domain/project.ts';
import { assertProjectNameFree } from './name-taken.ts';
import { requireWorkspace } from './require-workspace.ts';
import { projectsWithTombstones } from './workspace-storage.ts';
import { defaultWorkspaceOf } from './workspaces.ts';

import type { OutputRootPolicy } from '../domain/output-root-policy.ts';
import type { EventBus } from '../../events/index.ts';
import type { Clock, IdGen } from '../../system/index.ts';
import type { ProjectRepository, WorkspaceRepository } from './ports.ts';
import type { Project, ProjectAddInput } from '@onart/contracts';

/** What `makeAddProject` needs. */
export interface AddProjectDeps {
  projects: ProjectRepository;
  workspaces: Pick<WorkspaceRepository, 'list' | 'findById'>;
  ids: IdGen;
  clock: Clock;
  /** Gets `project.created` for every project added. */
  bus: EventBus;
  /** Where an output root may not be (model folders, the engine, service folders, C:). */
  outputRootPolicy: OutputRootPolicy;
  /** The gallery folder in force, read at each call: a workspace's default place lies in it. */
  gallery: () => string;
  /** Whether a folder exists and holds anything (a folder of the user's in an own place): a new project's folder is never one. */
  occupied: (folder: string) => boolean;
}

/** Whether a project, a deleted one waiting for its trash too (`add` creates no folder, so its root may not exist yet), has this root or one inside it. */
const rootTaken = (projects: ProjectRepository, root: string): boolean =>
  projectsWithTombstones(projects).some((other) => isWithinFolder(other.outputRoot.win, root));

/** Answers `projects.add` and `onart project add`. */
export type AddProject = (input: ProjectAddInput) => Promise<Project>;

/**
 * Builds the `projects.add` use case: a new project with a fresh id; the name defaults to
 * the slug, and `project.created` goes out once it is stored. The output root is not created here: the first frame written there creates it.
 * The name is held to the rule of `projects.rename`: one another project has, in any letter case, is refused.
 * The project joins `input.workspaceId` or, with none, the first normal workspace; nothing is added to the anonymous session.
 * Without an `outputRoot` it is made in the workspace's place (`workspacePlace`): `<place>\<slug>`, else the first free `<slug>-2`, `<slug>-3` …
 * (past a folder that is or holds another project's root, a tombstone's included, and past anything that stands on the disk); the result passes the policy as a given root does.
 * @throws {AppError} `CONFLICT` when the slug is taken (the anonymous session's reserved slug always is), or (`details.reason: 'name-taken'`) the name, or (`'anonymous'`) the
 * workspace is the session, or (`'root-taken'`) a given `outputRoot` is, or holds, another project's root (a deleted one's too); `NOT_FOUND` for an unknown workspace;
 * `INVALID_INPUT` for a bad root or a root the policy refuses.
 */
export const makeAddProject =
  ({
    projects,
    workspaces,
    ids,
    clock,
    bus,
    outputRootPolicy,
    gallery,
    occupied,
  }: AddProjectDeps): AddProject =>
  (input) =>
    Promise.try(() => {
      if (projects.findBySlug(input.slug) !== undefined) {
        throw new AppError('CONFLICT', `A project "${input.slug}" already exists`, {
          details: { slug: input.slug },
        });
      }
      const workspace =
        input.workspaceId === undefined
          ? defaultWorkspaceOf(workspaces)
          : requireWorkspace(workspaces, input.workspaceId);
      const place = workspacePlace(workspace, gallery());
      if (place === null) {
        throw conflictRefusal('anonymous', 'A project cannot be added to the anonymous session');
      }
      const name = (input.name ?? input.slug).trim();
      assertProjectNameFree({ projects, workspaces }, workspace.id, name);
      const outputRoot =
        input.outputRoot ??
        newProjectRoot(place, input.slug, (root) => rootTaken(projects, root) || occupied(root));
      const refusal = outputRootPolicy(outputRoot);
      if (refusal !== undefined) {
        throw new AppError('INVALID_INPUT', refusal, { details: { outputRoot } });
      }
      // a root given by hand meets the same rule as a computed one: no sharing a folder with a project, a deleted one included
      if (input.outputRoot !== undefined && rootTaken(projects, outputRoot)) {
        throw conflictRefusal(
          'root-taken',
          `${outputRoot} is, or holds, the folder of another project`,
          { outputRoot },
        );
      }
      const project = buildProject({
        id: ids.next('project'),
        slug: input.slug,
        name,
        workspaceId: workspace.id,
        outputRoot,
        defaultModel: input.defaultModel,
        createdAt: clock.now().toISOString(),
      });
      projects.insert(project);
      bus.publish({ type: 'project.created', data: project });
      return project;
    });
