import { win32 } from 'node:path';

import { AppError } from '@onart/contracts';

import { planCrop } from '../domain/crop-plan.ts';
import { needCropSource } from './frame-lookup.ts';

import type { CropPlan, ImageSize } from '../domain/crop-plan.ts';
import type { FrameLock } from './frame-lock.ts';
import type { UploadAsset } from './import-asset.ts';
import type { FrameBytes, FrameFiles, FrameRepository } from './ports.ts';
import type { ProjectRepository, WorkspaceRepository } from '../../projects/index.ts';
import type { Asset, Frame, FramesCropInput } from '@onart/contracts';

/** What `makeCropCanvas` needs. */
export interface CropCanvasDeps {
  frames: Pick<FrameRepository, 'findById'>;
  files: Pick<FrameFiles, 'cropBytes' | 'resampleBytes' | 'growBytes' | 'maskBytes'>;
  /** The one reader of stored pictures: the picture the canvas is made of. */
  bytes: Pick<FrameBytes, 'read'>;
  projects: Pick<ProjectRepository, 'findById'>;
  workspaces: Pick<WorkspaceRepository, 'findById'>;
  /** Stores a made picture as an asset of the frame's project: where a model reads the canvas and its mask from. */
  uploadAsset: UploadAsset;
  /** The frame actions' lock: the source is read while no other action moves or trashes it. */
  lock: FrameLock;
}

/** The pictures a model draws a `frames.crop` result from, both stored as assets of the source's project. */
export interface CropCanvas {
  /** The frame the canvas was made from: the new frame's parent. */
  readonly source: Frame;
  /** What was decided of the rectangle and the scale. */
  readonly plan: CropPlan;
  /** The picture the model starts from: the source's picture scaled, cut and padded to the rectangle's size, margins opaque. */
  readonly init: Asset;
  /** The area mask over the margins and the seam (white, the edit kind); absent when nothing grows (a redraw of the cut as it is). */
  readonly mask: Asset | undefined;
}

/** Makes the canvas of `frames.crop`. */
export type PrepareCropCanvas = (input: FramesCropInput) => Promise<CropCanvas>;

/** The name an asset made from a frame's picture carries, to tell it from a ref in the refs zone. */
const assetName = (source: Frame, part: 'canvas' | 'mask'): string => {
  const from = source.files.image.win;
  return `${win32.basename(from, win32.extname(from))}_${part}.png`;
};

/** Checks that a stored picture has the size the canvas was meant to have. @throws {AppError} `INTERNAL`. */
const assertSize = (asset: Asset, want: ImageSize): void => {
  if (asset.width !== want.width || asset.height !== want.height) {
    throw new AppError('INTERNAL', 'The canvas is not the size asked', {
      details: { asked: want, got: { width: asset.width, height: asset.height } },
    });
  }
};

/**
 * Builds the picture and the mask of a `frames.crop` a model draws: the source's picture scaled when the scale asks, then either
 * cut to the rectangle (a redraw, nothing grows) or its visible part padded with copies of its own edge pixels to the rectangle's
 * size, opaque (a grow), and for a grow the white mask over the margins and `CANVAS_OVERLAP` px into the picture on each side that
 * grew. Both are stored as assets; the source's file and row are only read. It runs under `deps.lock`.
 * @throws {AppError} `NOT_FOUND` for an unknown frame or a picture gone from disk; `INVALID_INPUT` for a frame that is not active or
 * a rectangle with no pixel of the picture; `CONFLICT` (`session`) for a frame of the anonymous session (an agent's call is answered
 * `NOT_FOUND` as for an unknown frame).
 */
export const makeCropCanvas =
  (deps: CropCanvasDeps): PrepareCropCanvas =>
  ({ id, rect, scale, author = 'user' }) =>
    deps.lock(async () => {
      const source = needCropSource(deps, id, author);
      const plan = planCrop(source, rect, scale);
      const picture = await deps.bytes.read(source);
      const scaled = plan.resampled
        ? await deps.files.resampleBytes(picture, plan.scaled)
        : picture;
      const size = { width: rect.width, height: rect.height };
      const canvas = plan.grows
        ? await deps.files.growBytes(scaled, { visible: plan.visible, margins: plan.margins })
        : await deps.files.cropBytes(scaled, rect);
      const mask = plan.grows ? await deps.files.maskBytes(size, plan.keep) : undefined;
      const init = await deps.uploadAsset({
        projectId: source.projectId,
        name: assetName(source, 'canvas'),
        bytes: canvas,
      });
      assertSize(init, size);
      const maskAsset =
        mask === undefined
          ? undefined
          : await deps.uploadAsset({
              projectId: source.projectId,
              name: assetName(source, 'mask'),
              bytes: mask,
            });
      if (maskAsset !== undefined) {
        assertSize(maskAsset, size);
      }
      return { source, plan, init, mask: maskAsset };
    });
