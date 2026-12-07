import { z } from 'zod';

import { FrameIdSchema, ProjectIdSchema, SlugSchema, TurnIdSchema } from './ids.ts';
import { PickFrameSchema } from './pick-list.ts';
import { AgentAuthorSchema } from './request.ts';
import { TurnSchema } from './turn.ts';

/** The most frames one note names. */
export const MAX_NOTE_FRAMES = 50;
/** The longest note, in characters. */
export const MAX_NOTE_LENGTH = 4000;

/**
 * Input of `turns.post` (`onart post`): an agent's note in a thread (default `main`, created on
 * first use), the frames it names (of the same project) and the turn it is about. Without
 * `about` the note is about the author's newest generation turn in the thread; an author with
 * none there posts a standalone note.
 */
export const TurnsPostInputSchema = z.strictObject({
  projectId: ProjectIdSchema,
  thread: SlugSchema.optional(),
  author: AgentAuthorSchema,
  message: z.string().min(1).max(MAX_NOTE_LENGTH),
  frameIds: z.array(FrameIdSchema).max(MAX_NOTE_FRAMES).optional(),
  about: TurnIdSchema.optional(),
});
/** Input of `turns.post`. */
export type TurnsPostInput = z.infer<typeof TurnsPostInputSchema>;

/** Output of `turns.post`: the note turn and the frames it names, as `onart picks` shows them. */
export const TurnsPostResultSchema = z.object({
  turn: TurnSchema,
  frames: z.array(PickFrameSchema),
});
/** Output of `turns.post`. */
export type TurnsPostResult = z.infer<typeof TurnsPostResultSchema>;
