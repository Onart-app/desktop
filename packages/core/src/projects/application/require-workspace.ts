import { AppError } from '@onart/contracts';

import type { WorkspaceRepository } from './ports.ts';
import type { Workspace, WorkspaceId } from '@onart/contracts';

/** The `NOT_FOUND` for a workspace nobody holds, with `details.id` like every `No <thing>`. */
export const workspaceNotFound = (id: WorkspaceId): AppError =>
  new AppError('NOT_FOUND', `No workspace ${id}`, { details: { id } });

/**
 * The workspace with this id.
 * @throws {AppError} `NOT_FOUND` for an unknown workspace, with `details.id`.
 */
export const requireWorkspace = (
  workspaces: Pick<WorkspaceRepository, 'findById'>,
  id: WorkspaceId,
): Workspace => {
  const workspace = workspaces.findById(id);
  if (workspace === undefined) {
    throw workspaceNotFound(id);
  }
  return workspace;
};
