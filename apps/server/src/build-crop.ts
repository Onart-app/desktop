import { makeCropFrames, makeGetDraft } from '@onart/core';

import { panelOfProject } from './crop-panel.ts';

import type { RouterContext } from './router-context.ts';
import type { CropFrames, SubmitGeneration } from '@onart/core';
import type { guardedFramesOf } from './frame-guard.ts';

/**
 * `frames.crop` over the guarded frame actions and the one submit: a rectangle inside the picture is the guarded cut, a margin or a
 * redraw is a queued job of the submit over a canvas the guarded canvas action stores. The panel is the frame's workspace's draft.
 */
export const buildCropFrames = (
  { stores, adapters }: Pick<RouterContext, 'stores' | 'adapters'>,
  frames: Pick<ReturnType<typeof guardedFramesOf>, 'cropFrame' | 'cropCanvas' | 'cropCheck'>,
  submit: SubmitGeneration,
): CropFrames =>
  makeCropFrames({
    frames: stores.frames,
    adapters,
    jobs: stores.jobs,
    check: frames.cropCheck,
    cut: frames.cropFrame,
    canvas: frames.cropCanvas,
    submit,
    panel: panelOfProject({
      projects: stores.projects,
      getDraft: makeGetDraft({ meta: stores.meta, workspaces: stores.workspaces, adapters }),
    }),
  });
