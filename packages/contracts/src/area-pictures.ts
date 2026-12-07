import { z } from 'zod';

import { DetailBoxSchema } from './area-mask.ts';
import { FrameIdSchema, JobIdSchema } from './ids.ts';
import { PathPairSchema } from './paths.ts';

/**
 * One picture an area pass of a graph shows apart: a detail area its `crop` (cut and enlarged: what the model is given) and its
 * `redraw` (the sampler copy's decode at the working size); the edit pass and the remove pass their `redraw` alone, the whole frame
 * (or its draw box) at once. A graph built with `pictures` lists them; the list is never stored with a job.
 */
export const AreaPictureSchema = z.object({
  /** The `PreviewImage` node of the graph that shows it. */
  node: z.string().min(1),
  pass: z.enum(['detail', 'edit', 'remove']),
  /** The detail area's number, 1-based, in the order drawn; absent for the edit and the remove pass. */
  area: z.int().positive().optional(),
  role: z.enum(['crop', 'redraw']),
});
/** One picture an area pass of a graph shows apart. */
export type AreaPicture = z.infer<typeof AreaPictureSchema>;

/** Input of `frames.areas`. */
export const FramesAreasInputSchema = z.strictObject({ frameId: FrameIdSchema });
/** Input of `frames.areas`. */
export type FramesAreasInput = z.infer<typeof FramesAreasInputSchema>;

/**
 * Output of `frames.areas`: the pictures a development studio kept of the run that made the frame, in the order the passes drew them
 * (a frame with none answers an empty list). A detail area's picture names its `box` in the frame's pixels: the grown box and, as
 * `bounds`, the painted area's own box.
 */
export const FrameAreasSchema = z.object({
  frameId: FrameIdSchema,
  jobId: JobIdSchema.optional(),
  pictures: z.array(
    AreaPictureSchema.omit({ node: true }).extend({
      box: DetailBoxSchema.omit({ prompt: true }).optional(),
      path: PathPairSchema,
    }),
  ),
});
/** Output of `frames.areas`. */
export type FrameAreas = z.infer<typeof FrameAreasSchema>;
