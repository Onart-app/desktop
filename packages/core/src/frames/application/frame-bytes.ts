import { AppError } from '@onart/contracts';

import { isSessionProject } from './frame-lookup.ts';

import type { AssetRepository, FrameBytes, FrameRepository, ImageTranscoder } from './ports.ts';
import type { SessionPictures } from './session-pictures.ts';
import type { ProjectRepository, WorkspaceRepository } from '../../projects/index.ts';
import type { Asset, AssetId, Frame, FrameId, ImageRef } from '@onart/contracts';

/** What `makeFrameBytes` stands on. */
export interface FrameBytesDeps {
  /** The plain reader: a normal picture's bytes are its file. */
  transcoder: Pick<ImageTranscoder, 'read'>;
  projects: Pick<ProjectRepository, 'findById'>;
  workspaces: Pick<WorkspaceRepository, 'findById'>;
  /** Opens a session picture's container. */
  session: Pick<SessionPictures, 'read'>;
}

/** The file a stored frame's or asset's picture lies in. */
export const storedPathOf = (source: Frame | Asset): string =>
  'files' in source ? source.files.image.win : source.path.win;

/**
 * Builds the one reader of stored pictures. A frame or asset of a project in the anonymous session (told by its
 * workspace's kind, as `inSession` does: no id marker) is opened from its sealed container in memory; any other is read
 * as the file it names, exactly as before. Nothing it returns is cached or written.
 */
export const makeFrameBytes = ({
  transcoder,
  projects,
  workspaces,
  session,
}: FrameBytesDeps): FrameBytes => ({
  read: async (source) => {
    const path = storedPathOf(source);
    return isSessionProject(workspaces, projects.findById(source.projectId))
      ? (await session.read(path)).image
      : transcoder.read(path);
  },
});

/** What `makeRefBytes` stands on. */
export interface RefBytesDeps {
  frames: Pick<FrameRepository, 'findById'>;
  assets: Pick<AssetRepository, 'findById'>;
  frameBytes: FrameBytes;
}

/** Reads the picture an image ref (a frame id or an asset id) names. */
export type RefBytes = (ref: ImageRef) => Promise<Uint8Array>;

/** The frame or asset an image ref names, or undefined when there is none. */
export const findImage = (
  { frames, assets }: Pick<RefBytesDeps, 'frames' | 'assets'>,
  ref: ImageRef,
): Frame | Asset | undefined =>
  ref.startsWith('frm_') ? frames.findById(ref as FrameId) : assets.findById(ref as AssetId);

/**
 * Builds the reader of a ref's picture through {@link FrameBytes}: what a job of the anonymous session hands its engine as the
 * input's bytes, since its pictures are sealed on disk.
 * @throws {AppError} `NOT_FOUND` for a ref that is no frame or asset.
 */
export const makeRefBytes =
  ({ frames, assets, frameBytes }: RefBytesDeps): RefBytes =>
  async (ref) => {
    const found = findImage({ frames, assets }, ref);
    if (found === undefined) {
      throw new AppError('NOT_FOUND', `No image ${ref}`, { details: { ref } });
    }
    return frameBytes.read(found);
  };
