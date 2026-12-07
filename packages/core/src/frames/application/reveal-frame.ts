import { inSession } from './frame-lookup.ts';
import { conflictRefusal } from '../../system/index.ts';

import type { GetFrame } from './get-frame.ts';
import type { FileRevealer } from './ports.ts';
import type { ProjectRepository, WorkspaceRepository } from '../../projects/index.ts';
import type { FrameId, PathPair } from '@onart/contracts';

/** What `makeRevealFrame` needs. */
export interface RevealFrameDeps {
  getFrame: GetFrame;
  revealer: FileRevealer;
  /** With `workspaces`, tells a frame of the anonymous session: its file is sealed, Explorer would show nothing useful. */
  projects: Pick<ProjectRepository, 'findById'>;
  workspaces: Pick<WorkspaceRepository, 'findById'>;
}

/** Answers `frames.reveal`: Explorer opens with the frame's file selected. */
export type RevealFrame = (input: { id: FrameId }) => Promise<{ path: PathPair }>;

/**
 * Builds `frames.reveal`. The path comes only from the frame's database row, never
 * from the request. A frame of the anonymous session is refused: its file is one sealed container no viewer
 * opens, and its folder is the session's own.
 * @throws {AppError} `NOT_FOUND` for an unknown frame or a file gone from disk; `CONFLICT` (`details.reason: 'anonymous'`)
 * for a session frame.
 */
export const makeRevealFrame =
  ({ getFrame, revealer, projects, workspaces }: RevealFrameDeps): RevealFrame =>
  async ({ id }) => {
    const frame = await getFrame({ id });
    if (inSession({ projects, workspaces }, frame)) {
      throw conflictRefusal('anonymous', 'A frame of the anonymous session has no file to show', {
        id,
      });
    }
    const { image } = frame.files;
    await revealer.reveal(image.win);
    return { path: image };
  };
