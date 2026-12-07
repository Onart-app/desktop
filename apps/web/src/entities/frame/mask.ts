import { isGeneratedFrame } from '@onart/contracts';

import type { AssetId, Frame, ModelModeInfo } from '@onart/contracts';

/**
 * The painted area of an inpainting edit as the panel holds it: the uploaded mask file (an asset of the project, or of the session) and
 * the size of the base it was painted on, which the file has too (the mask is tied to the base's pixels).
 */
export interface MaskRef {
  /** The uploaded mask: a PNG of the base's size, red = repaint (the studio's one convention). */
  id: AssetId;
  width: number;
  height: number;
  /** The mask is a file of the anonymous session: it never follows into a normal project nor into the stored draft. */
  session?: true;
  /**
   * The mask also holds detail areas (its green channel): how many, and the strength he set for them (`DETAIL_STRENGTH`; absent: «Авто», the request names none and the studio
   * picks by each area's size). Absent: the mask is an area edit's alone. A mask with detail areas is not kept in the stored draft: it lives while the page does.
   */
  detail?: { areas: number; strength?: number };
  /**
   * The mask also holds remove areas (its blue channel): how many. Absent: it holds none, and the request has no remove pass. The
   * stored draft keeps it.
   */
  remove?: { areas: number } | undefined;
  /** The mask holds no edit (fix) area, only remove or detail ones. Absent: it holds edit areas. */
  editless?: true;
}

/** Whether `mask` holds edit areas (the area edit's own red areas, the fix kind). */
export const maskHasEdits = (mask: MaskRef): boolean => mask.editless !== true;

/**
 * Whether `mask` holds areas that run with no text of their own and no instruction (the remove and fix kinds run their kind's default
 * text), so a press needs no prompt. Detail areas alone do not: they are a pass of their own.
 */
export const maskRunsDefaults = (mask: MaskRef): boolean =>
  mask.remove !== undefined || maskHasEdits(mask);

/**
 * Whether `frame` was made by an inpainting edit: it was made from an init image and a mask. The test is the inputs the frame
 * records, never a mode's name (mode names are open). A frame made in a mode that takes no mask (`modes`, the modes of its model, given)
 * took the mask for its detail areas alone: it is a detail version, not an area edit.
 */
export const isMaskedFrame = (frame: Frame, modes?: readonly ModelModeInfo[]): boolean =>
  isGeneratedFrame(frame) &&
  frame.init !== undefined &&
  frame.mask !== undefined &&
  modes?.find((mode) => mode.name === frame.mode)?.inputs.mask !== false;
