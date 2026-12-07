import { ActEnded, DEAD_REASONS, swapFlips } from '../../shared/lib/index.ts';
import { workspaceRefusalReason } from './workspaces.ts';

import type { StudioClient } from '../../shared/api/index.ts';
import type { ActFlip } from '../../shared/lib/index.ts';
import type { Project, Workspace, WorkspaceId } from '@onart/contracts';

/** What the flips of a workspace act need: the client and the call that reads the lists again. */
export interface WorkspaceFlipIo {
  client: StudioClient;
  /** Asks the workspaces again. */
  refresh: () => Promise<unknown>;
  /** Asks the projects again (after a move). */
  refreshProjects: () => Promise<unknown>;
}

/** The workspace `id` as the studio has it now; one that is gone ends the row. */
export async function workspaceNow(client: StudioClient, id: WorkspaceId): Promise<Workspace> {
  const found = (await client.workspaces.list()).find((one) => one.id === id);
  if (found === undefined) {
    throw new ActEnded();
  }
  return found;
}

/**
 * The two sides of an added workspace's row: undo deletes it while it is empty (a workspace with a frame in it ends the row,
 * the studio refuses with `CONFLICT`; the empty project it started with goes with it), redo adds it again under its name (a new id, the next undo meets that one).
 */
export function workspaceAddFlips(
  io: WorkspaceFlipIo,
  made: Workspace,
): { undo: ActFlip; redo: ActFlip } {
  let id = made.id;
  return {
    undo: async () => {
      try {
        await io.client.workspaces.delete({ id });
      } catch (error) {
        // only a workspace with something in it ends the row; a gallery on the move refuses the same call for a while
        throw workspaceRefusalReason(error) === 'not-empty'
          ? new ActEnded(DEAD_REASONS.notEmpty)
          : error;
      }
      await Promise.all([io.refresh(), io.refreshProjects()]);
    },
    redo: async () => {
      id = (await io.client.workspaces.add({ name: made.name })).id;
      await Promise.all([io.refresh(), io.refreshProjects()]);
    },
  };
}

/** The sides of a rename's row: they swap the name the workspace has now for the one it had. */
export function workspaceRenameFlips(
  io: WorkspaceFlipIo,
  id: WorkspaceId,
  was: string,
): { undo: ActFlip; redo: ActFlip } {
  return swapFlips(was, {
    read: async () => (await workspaceNow(io.client, id)).name,
    write: async (name) => {
      await io.client.workspaces.rename({ id, name });
      await io.refresh();
    },
  });
}

/** The sides of a project's move: they swap the workspace the project is in now for the one it was in. */
export function workspaceMoveFlips(
  io: WorkspaceFlipIo,
  project: Project,
): { undo: ActFlip; redo: ActFlip } {
  return swapFlips<WorkspaceId>(project.workspaceId, {
    read: async () => {
      const found = (await io.client.projects.list()).find((one) => one.id === project.id);
      if (found === undefined) {
        throw new ActEnded();
      }
      return found.workspaceId;
    },
    write: async (workspaceId) => {
      await io.client.workspaces.moveProject({ projectId: project.id, workspaceId });
      await io.refreshProjects();
    },
  });
}
