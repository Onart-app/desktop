import { AppError } from '@onart/contracts';

import type { AssetRepository, FrameRepository } from './ports.ts';
import type { Asset, Frame, ImageRef, ProjectId, ResolvedImage } from '@onart/contracts';

/** What `makeResolveImages` needs. */
export interface ResolveImagesDeps {
  frames: Pick<FrameRepository, 'findById'>;
  assets: Pick<AssetRepository, 'findById'>;
}

/** Turns the image refs of a request into files with hashes and sizes. */
export type ResolveImages = (projectId: ProjectId, refs: readonly ImageRef[]) => ResolvedImage[];

/** A stored frame or asset as the resolved image `ref` names. */
export const resolvedOf = (ref: ImageRef, found: Frame | Asset): ResolvedImage =>
  'imageSha256' in found
    ? {
        ref,
        sha256: found.imageSha256,
        path: found.files.image.win,
        width: found.width,
        height: found.height,
      }
    : {
        ref,
        sha256: found.sha256,
        path: found.path.win,
        width: found.width,
        height: found.height,
      };

/**
 * Builds the resolver of image refs (a frame id or an asset id): each becomes its file
 * path, content hash and pixel size, in the order given. A ref that belongs to another
 * project, or a frame deleted for good (`purged`), is as unknown as a missing one.
 * @throws {AppError} `NOT_FOUND` when a ref is not a frame or asset of the project.
 */
export const makeResolveImages =
  ({ frames, assets }: ResolveImagesDeps): ResolveImages =>
  (projectId, refs) =>
    refs.map((ref): ResolvedImage => {
      const found = ref.startsWith('frm_')
        ? frames.findById(ref as `frm_${string}`)
        : assets.findById(ref as `ast_${string}`);
      // a frame deleted for good has no file any more: as unknown as a missing one
      if (found?.projectId !== projectId || ('status' in found && found.status === 'purged')) {
        throw new AppError('NOT_FOUND', `No image ${ref} in this project`, { details: { ref } });
      }
      return resolvedOf(ref, found);
    });
