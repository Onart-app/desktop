/**
 * Everything the gallery can do with frames: the right-click menu's rows and the keys share these ids. This one array is the list: the
 * `FrameActionId` type and the check of a menu's value both come from it, so an id exists in both or in neither. A new id also needs its
 * menu words (`frameActionWords` throws for one with no row, and the menu test walks every id).
 */
export const FRAME_ACTION_IDS = [
  'open',
  'open-in-project',
  'ref',
  'prompt',
  'params',
  'other-model',
  'compare-original',
  'describe',
  'edit',
  'inpaint',
  'comment',
  'variants',
  'detail',
  'detail-areas',
  'upscale',
  'upscale-to',
  'crop',
  'cutout',
  'whiten',
  'clean',
  'save',
  'duplicate',
  'sheet',
  'reveal',
  'copy-image',
  'copy-prompt',
  'copy-seed',
  'select-all',
  'to-start',
  'to-end',
  'keep-only',
  'like',
  'dislike',
  'favorite',
  'collect',
  'uncollect',
  'move',
  'trash',
  'restore',
  'purge',
] as const;

/** One action on frames. */
export type FrameActionId = (typeof FRAME_ACTION_IDS)[number];

const KNOWN: ReadonlySet<string> = new Set(FRAME_ACTION_IDS);

/** Whether `value` (a menu row's value) names a frame action. */
export function isFrameAction(value: string): value is FrameActionId {
  return KNOWN.has(value);
}
