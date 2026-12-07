import { SHEET_FRAMES_MAX } from '@onart/contracts';

import { COMPARED_FRAMES } from '../../entities/frame/index.ts';

import type { FrameActionId } from './frame-action-id.ts';

/**
 * The actions that need exactly one frame; with several selected they are hidden (ui-controls) and their keys do nothing.
 */
const SINGLE_FRAME: ReadonlySet<FrameActionId> = new Set<FrameActionId>([
  'open-in-project',
  'prompt',
  'params',
  'other-model',
  'compare-original',
  'describe',
  'edit',
  'inpaint',
  'crop',
  'comment',
  'detail',
  'detail-areas',
  'reveal',
  'copy-image',
  'copy-prompt',
  'copy-seed',
  'keep-only',
]);

/** Whether `action` works on one frame only. */
export function needsOneFrame(action: FrameActionId): boolean {
  return SINGLE_FRAME.has(action);
}

/**
 * Whether `action` works on `count` selected frames: «Відкрити» on one or two (compared), «Контактний аркуш» on two up to
 * the most one sheet takes (`SHEET_FRAMES_MAX`; a sheet of one is the frame), the one-frame actions on one, the rest on any.
 */
export function fitsCount(action: FrameActionId, count: number): boolean {
  if (action === 'open') {
    return count <= COMPARED_FRAMES;
  }
  if (action === 'sheet') {
    return count > 1 && count <= SHEET_FRAMES_MAX;
  }
  return count <= 1 || !needsOneFrame(action);
}

/**
 * What a frame with no request cannot do (an imported picture): it has
 * no prompt, seed, model or request, so «Промт у поле», «Застосувати параметри», both copies and
 * «Згенерувати ще раз», «Деталізувати» and «Деталізувати» › «Ділянки…» are hidden for it and their keys do nothing: they redraw
 * with the frame's own prompt, seed and model.
 */
export const NEEDS_REQUEST: ReadonlySet<FrameActionId> = new Set<FrameActionId>([
  'detail',
  'detail-areas',
  'prompt',
  'params',
  'other-model',
  'compare-original',
  'copy-prompt',
  'copy-seed',
  'variants',
]);

/** `action` when it applies to a frame with no request (`hasParams` false), else null. */
export function requestlessAction(action: FrameActionId): FrameActionId | null {
  return NEEDS_REQUEST.has(action) ? null : action;
}
