import { DEFAULT_PROJECT_NAME } from '@onart/contracts';

import { buildProject, SANDBOX_SLUG } from '../domain/project.ts';
import { defaultWorkspaceOf } from './workspaces.ts';

import type { Clock, IdGen } from '../../system/index.ts';
import type { ProjectRepository, WorkspaceRepository } from './ports.ts';
import type { Project } from '@onart/contracts';

/** What `makeEnsureSandboxProject` needs; `root` is `<data-dir>\projects\sandbox`. */
export interface EnsureSandboxProjectDeps {
  projects: ProjectRepository;
  workspaces: Pick<WorkspaceRepository, 'list'>;
  ids: IdGen;
  clock: Clock;
  /** The sandbox's output root, a Windows absolute path. */
  root: string;
}

/** Gives a studio with no project its sandbox: the project made now, or `undefined` when a project exists. */
export type EnsureSandboxProject = () => Promise<Project | undefined>;

/**
 * Builds the start-up step that gives a studio with no project at all its first collection: a fresh
 * data dir, an agent's or a test's studio. Run on every start, it adds nothing while any project exists, so a sandbox
 * the user deleted stays deleted; it is named «Колекція» (`DEFAULT_PROJECT_NAME`, as a workspace's own first one is)
 * while its slug and folder stay `sandbox`; it lands in the first normal workspace; a sandbox already there is left as it is (its root is not moved
 * when the data dir moved).
 */
export const makeEnsureSandboxProject =
  ({ projects, workspaces, ids, clock, root }: EnsureSandboxProjectDeps): EnsureSandboxProject =>
  () =>
    Promise.try(() => {
      if (projects.list().length > 0) {
        return undefined;
      }
      const project = buildProject({
        id: ids.next('project'),
        slug: SANDBOX_SLUG,
        name: DEFAULT_PROJECT_NAME,
        workspaceId: defaultWorkspaceOf(workspaces).id,
        outputRoot: root,
        createdAt: clock.now().toISOString(),
      });
      projects.insert(project);
      return project;
    });
