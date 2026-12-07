import type { Where } from './where.ts';
import type { WorkspaceId } from '@onart/contracts';

/**
 * Keeps only the rows of the projects in one workspace (`workspaceId`) and/or only those in normal workspaces (`normalOnly`:
 * what an agent may see; `anonymousOnly`: the session side) in `where`, by the SQL expression holding the project id; no clause for no filter. Shared
 * by `frames.list` and `jobs.list`.
 */
export const andWorkspace = (
  where: Where,
  projectColumn: string,
  filter: {
    workspaceId?: WorkspaceId | undefined;
    normalOnly?: boolean | undefined;
    anonymousOnly?: boolean | undefined;
  },
): void => {
  if (filter.workspaceId !== undefined) {
    where.and(
      `${projectColumn} IN (SELECT id FROM projects WHERE workspace_id = ?)`,
      filter.workspaceId,
    );
  }
  if (filter.normalOnly === true) {
    where.and(
      `${projectColumn} IN (SELECT p.id FROM projects p JOIN workspaces w ON w.id = p.workspace_id WHERE w.kind = 'normal')`,
    );
  }
  if (filter.anonymousOnly === true) {
    where.and(
      `${projectColumn} IN (SELECT p.id FROM projects p JOIN workspaces w ON w.id = p.workspace_id WHERE w.kind = 'anonymous')`,
    );
  }
};
