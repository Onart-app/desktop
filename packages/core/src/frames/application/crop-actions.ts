import { AppError } from '@onart/contracts';

import { makeCropCanvas } from './crop-canvas.ts';
import { makeCropFrame } from './crop-frame.ts';
import { needCropSource } from './frame-lookup.ts';

import type { CropCanvasDeps, PrepareCropCanvas } from './crop-canvas.ts';
import type { CropFrame, CropFrameDeps } from './crop-frame.ts';
import type { FramesCropInput } from '@onart/contracts';

/** What the two `frames.crop` actions need of the frame actions' deps; the readers and the upload are the ones that may be absent. */
type CropActionDeps = Omit<CropFrameDeps & CropCanvasDeps, 'bytes' | 'lock' | 'uploadAsset'> & {
  bytes?: CropFrameDeps['bytes'] | undefined;
  uploadAsset?: CropCanvasDeps['uploadAsset'] | undefined;
};

/**
 * The refusals of `frames.crop` that come before everything else: an unknown or inactive frame and a frame of the anonymous session.
 * Nothing is read or written.
 */
export type CheckCrop = (input: Pick<FramesCropInput, 'id' | 'author'>) => Promise<void>;

/**
 * The frame actions behind `frames.crop`: the check that comes first, then the cut or resample made at once and the canvas a model
 * draws a margin or a redraw on, both under the actions' lock. Each of those answers `INTERNAL` where the studio is wired without
 * what it reads or stores with.
 */
export const makeCropActions = (
  deps: CropActionDeps,
  lock: CropFrameDeps['lock'],
): { cropFrame: CropFrame; cropCanvas: PrepareCropCanvas; cropCheck: CheckCrop } => ({
  cropCheck: ({ id, author }) =>
    Promise.try(() => {
      needCropSource(deps, id, author);
    }),
  cropFrame: (input) =>
    deps.bytes === undefined
      ? Promise.reject(new AppError('INTERNAL', 'This studio cannot read the pictures to crop'))
      : makeCropFrame({ ...deps, bytes: deps.bytes, lock })(input),
  cropCanvas: (input) =>
    deps.bytes === undefined || deps.uploadAsset === undefined
      ? Promise.reject(new AppError('INTERNAL', 'This studio cannot make a canvas to draw on'))
      : makeCropCanvas({ ...deps, bytes: deps.bytes, uploadAsset: deps.uploadAsset, lock })(input),
});
