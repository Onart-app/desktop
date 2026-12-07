import { isSessionProject } from './frame-lookup.ts';
import { pack, unpack } from '../domain/session-frame.ts';

import type { SessionContainer } from '../domain/session-frame.ts';
import type { FrameFiles, ImageTranscoder } from './ports.ts';
import type { SessionFolders, SessionKey, WorkspaceRepository } from '../../projects/index.ts';
import type { Project } from '@onart/contracts';

/** What `makeSessionPictures` stands on. */
export interface SessionPicturesDeps {
  /** The session's key: it seals and opens, and never leaves its adapter. */
  key: Pick<SessionKey, 'seal' | 'unseal'>;
  /** Tells a project of the anonymous session by its workspace's kind. */
  workspaces: Pick<WorkspaceRepository, 'findById'>;
  folders: Pick<SessionFolders, 'previewsRoot' | 'dragRoot'>;
  /** The one plain byte reader. */
  transcoder: Pick<ImageTranscoder, 'read'>;
  /** Only `writeBytes` is used: a container is a new file, never overwritten. */
  files: Pick<FrameFiles, 'writeBytes'>;
}

/**
 * The anonymous session's sealed files: the one place a picture of the session is sealed on its way to disk and opened
 * on its way back. Every writer of a session picture (a saved frame, an import, a ref, a preview) and the reader
 * `FrameBytes` go through it; nothing else holds the key's seal and open.
 */
export interface SessionPictures {
  /** Whether the project belongs to the anonymous session (a missing project does not). */
  isSession(project: Pick<Project, 'workspaceId'> | undefined): boolean;
  /** The folder of the sealed previews of the session `project` belongs to. */
  previewsRoot(project: Pick<Project, 'workspaceId'>): string;
  /** The folder of the plain files an OS drag of a session frame hands out (`S/drag`): they live until the session ends. */
  dragRoot(project: Pick<Project, 'workspaceId'>): string;
  /**
   * Seals `image` with its `meta` (empty for a ref or a preview) and writes the container as a new file at `path`.
   * @throws {AppError} `CONFLICT` when `path` exists, or (`details.reason: 'anonymous'`) while no key is held.
   */
  write(path: string, meta: string, image: Uint8Array): Promise<void>;
  /**
   * Opens the container at `path` in memory.
   * @throws {AppError} `NOT_FOUND` (details.path) when it is gone; `CONFLICT` (`anonymous`) while no key is held; `INTERNAL` for a
   * damaged one.
   */
  read(path: string): Promise<SessionContainer>;
  /** The plain bytes of a file outside the session's folders (the engine's output, the user's own picture), to be sealed. */
  readPlain(path: string): Promise<Uint8Array>;
}

/** Builds the session's sealed files over its key, its workspaces and the plain byte reader and writer. */
export const makeSessionPictures = ({
  key,
  workspaces,
  folders,
  transcoder,
  files,
}: SessionPicturesDeps): SessionPictures => ({
  isSession: (project) => isSessionProject(workspaces, project),
  previewsRoot: (project) => folders.previewsRoot(project.workspaceId),
  dragRoot: (project) => folders.dragRoot(project.workspaceId),
  write: (path, meta, image) => files.writeBytes(path, key.seal(pack(meta, image))),
  read: async (path) => unpack(key.unseal(await transcoder.read(path))),
  readPlain: (path) => transcoder.read(path),
});
