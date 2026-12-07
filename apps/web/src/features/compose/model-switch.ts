import { showToast } from '../../shared/ui/index.ts';
import { draftFlips, quiet } from './draft-burst.ts';
import { snapshotParams } from './frame-params.ts';
import { fitToModel } from './model-fit.ts';
import { w } from '../../shared/i18n/index.ts';

import type { useDraftStore } from './draft-store.ts';
import type { DraftParams } from './frame-params.ts';
import type { ProfileChoice } from './profiles.ts';
import type { ModelInfo } from '@onart/contracts';

/** The fields a model switch writes: the model with its profile's numbers, and the pictures and LoRAs it may take out (what «Скасувати» puts back). */
const SWITCH_KEYS = [
  'modelId',
  'profileKey',
  'aspect',
  'size',
  'sizeLocked',
  'sizeRatio',
  'sizeBase',
  'sizeLong',
  'steps',
  'cfg',
  'sampler',
  'scheduler',
  'params',
  'negativeOn',
  'transparent',
  'strength',
  'startImage',
  'loras',
  'refs',
  'base',
  'baseApplied',
  'mask',
  'images',
] as const satisfies readonly (keyof DraftParams)[];

/**
 * Switches the draft to `model` and starts on `start`, its default profile (the menu, the wheel and an agent's fill share it): whatever the
 * new model cannot take leaves the draft at once (`fitToModel`), one toast «Прибрано: …» saying what, and its «Скасувати» brings the
 * previous model and all of it back. A model that takes all the draft holds toasts nothing.
 */
export function switchModel(
  draft: ReturnType<typeof useDraftStore>,
  model: ModelInfo,
  start: ProfileChoice,
): void {
  const before = snapshotParams(draft, SWITCH_KEYS);
  const held = {
    refs: draft.refs,
    base: draft.base,
    baseApplied: draft.baseApplied,
    mask: draft.mask,
    startImage: draft.startImage,
    images: draft.images,
    loras: draft.loras,
  };
  const fit = fitToModel(model, held);
  if (fit.dropped.length === 0) {
    draft.selectModel(model, start);
  } else {
    // the toast's row is the act's one row: the switch's own burst row would stay behind its undo, a second step for one act
    quiet(() => {
      draft.selectModel(model, start);
      draft.assign(fit.values);
    });
    showToast({
      text: w().web.features.compose.removed(fit.dropped.join(', ')),
      mark: 'params' as const,
      ...draftFlips(draft, SWITCH_KEYS, before),
    });
  }
}
