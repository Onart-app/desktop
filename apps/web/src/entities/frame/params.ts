import { CROP_MODE, isGeneratedFrame, POSTPROCESS_KINDS } from '@onart/contracts';

import type { Frame, GeneratedFrame } from '@onart/contracts';

/** Whether a frame's `mode` names a procedure (`upscale-2048`, `cutout`, `crop`): such a frame has no request of its own. */
export function isProcedureMode(mode: string): boolean {
  return mode === CROP_MODE || (POSTPROCESS_KINDS as readonly string[]).includes(mode);
}

/**
 * Whether the frame carries generation parameters the panel can take («Застосувати параметри»): the studio generated it
 * from a request, or a procedure (upscale, cutout) made it from a generated frame and it takes that frame's. An
 * imported picture, and a child a procedure made from one (`imported` itself), have none. A procedure frame whose chain has
 * since broken passes here and is told apart where its request is read (`requestSourceOf` of `features/compose`).
 */
export function hasParams(frame: Frame): frame is GeneratedFrame {
  return isGeneratedFrame(frame);
}
