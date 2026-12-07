import { z } from 'zod';

import { ProjectIdSchema } from './ids.ts';
import { ModeNameSchema, ModelIdSchema, ProfileNameSchema } from './manifest.ts';
import {
  AspectSchema,
  ImageRefSchema,
  RequestSizeSchema,
  SIZE_WITH_ASPECT_MESSAGE,
} from './request.ts';

/**
 * Input of `generate.size`: the fields of a generation request that decide the frame's size. `mode` is the one the request
 * would carry (`onart` infers it from the images like `onart run`, the panel picks it from the refs); the answer never guesses
 * one. `projectId` names the project the `refs` / `init` would be used in (one of another project is judged as it would follow), so it is required with them.
 */
export const FrameSizeInputSchema = z
  .strictObject({
    model: ModelIdSchema,
    mode: ModeNameSchema,
    profile: ProfileNameSchema.optional(),
    size: RequestSizeSchema.optional(),
    aspect: AspectSchema.optional(),
    projectId: ProjectIdSchema.optional(),
    refs: z.array(ImageRefSchema).optional(),
    init: ImageRefSchema.optional(),
  })
  .superRefine((input, ctx) => {
    if ((input.refs?.length ?? 0) > 0 || input.init !== undefined) {
      if (input.projectId === undefined) {
        ctx.addIssue({
          code: 'custom',
          path: ['projectId'],
          message: 'refs and init need projectId',
        });
      }
    }
    if (input.size !== undefined && typeof input.aspect === 'object') {
      ctx.addIssue({
        code: 'custom',
        path: ['size'],
        message: SIZE_WITH_ASPECT_MESSAGE,
      });
    }
  });
/** Input of `generate.size`. */
export type FrameSizeInput = z.infer<typeof FrameSizeInputSchema>;

/** Output of `generate.size`: the size the same request would be generated at, and what had to be bent to reach it. */
export const FrameSizeSchema = z.object({
  /** The mode the size was judged in: the one asked for. */
  mode: ModeNameSchema,
  width: z.int().positive(),
  height: z.int().positive(),
  /** What was bent (the model's limits, a `size` off the 32 grid of a `firstRef` mode): the `warnings` of a submit. */
  warnings: z.array(z.string()),
});
/** The size a request gets. */
export type FrameSize = z.infer<typeof FrameSizeSchema>;
