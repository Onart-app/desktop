import { z } from 'zod';

import {
  FrameIdSchema,
  JobIdSchema,
  ProjectIdSchema,
  ThreadIdSchema,
  TimestampSchema,
  TurnIdSchema,
} from './ids.ts';
import { StoredPostProcessRequestSchema } from './postprocess.ts';
import { AuthorSchema, StoredGenerationRequestSchema } from './request.ts';

const TurnBase = z.object({
  id: TurnIdSchema,
  projectId: ProjectIdSchema,
  threadId: ThreadIdSchema,
  author: AuthorSchema,
  /** An agent's note shown with the turn. */
  message: z.string().optional(),
  createdAt: TimestampSchema,
});

/**
 * One entry of a thread's feed: a generation with its request as sent and
 * its jobs, a post-processing run, a plain note, or an upload of the user's own pictures. A stored turn is read back by later
 * versions, so its request uses the non-strict `StoredGenerationRequestSchema`.
 */
export const TurnSchema = z.discriminatedUnion('kind', [
  TurnBase.extend({
    kind: z.literal('generate'),
    request: StoredGenerationRequestSchema,
    jobIds: z.array(JobIdSchema),
  }),
  TurnBase.extend({
    kind: z.literal('postprocess'),
    request: StoredPostProcessRequestSchema,
    jobIds: z.array(JobIdSchema),
  }),
  TurnBase.extend({
    kind: z.literal('note'),
    message: z.string().min(1),
    /** The frames the note names, in the order the agent gave them; absent when it named none. */
    frameIds: z.array(FrameIdSchema).optional(),
    /** The generation turn the note is about (it shows under that turn's group); absent: a standalone note. */
    aboutTurnId: TurnIdSchema.optional(),
  }),
  /**
   * One `frames.import` call that added frames: the group the uploaded pictures stand in.
   * It has no request and no jobs; the frames point at it by `turnId`.
   */
  TurnBase.extend({ kind: z.literal('import') }),
]);
/** One entry of a thread's feed. */
export type Turn = z.infer<typeof TurnSchema>;
