import { base } from './api-base.ts';
import { FrameAreasSchema, FramesAreasInputSchema } from './area-pictures.ts';
import { FramesVersionsInputSchema, FrameVersionsSchema } from './frame.ts';

/** The `frames` procedures that read what a frame's making left beside it: the history of its card and the pictures of its area passes. */
export const frameHistoryProcedures = {
  /**
   * The history of a frame's card: every row of the card, oldest first, trashed and purged ones too (the stubs of
   * deleted versions), each with `main` telling which one the gallery shows. A frame that was never edited answers itself.
   * `NOT_FOUND` for an unknown frame.
   */
  versions: base.input(FramesVersionsInputSchema).output(FrameVersionsSchema),
  /**
   * The pictures a development studio kept of the area passes of the run that made a frame (a detail area's crop and redraw, the
   * edit and the remove pass's redraw), in the order drawn, each with its path; a frame with none answers an empty list. Kept for
   * a week. `NOT_FOUND` for an unknown frame, `CONFLICT` (`details.reason: 'dev-only'`) in an installed studio, which keeps none.
   * PC-only.
   */
  areas: base.input(FramesAreasInputSchema).output(FrameAreasSchema),
};
