import { z } from 'zod';

import { ProjectIdSchema, SlugSchema, ThreadIdSchema, TimestampSchema } from './ids.ts';

/** The thread a command or post without one uses (`onart post`, `turns.post`). */
export const DEFAULT_THREAD_SLUG = 'main';

/** A thread: a feed of turns, created on first use by slug. */
export const ThreadSchema = z.object({
  id: ThreadIdSchema,
  projectId: ProjectIdSchema,
  slug: SlugSchema,
  createdAt: TimestampSchema,
});
/** A thread. */
export type Thread = z.infer<typeof ThreadSchema>;

/** Input of `threads.ensure`: the thread with this slug, created on first use. */
export const ThreadEnsureInputSchema = z.strictObject({
  projectId: ProjectIdSchema,
  slug: SlugSchema,
});
/** Input of `threads.ensure`. */
export type ThreadEnsureInput = z.infer<typeof ThreadEnsureInputSchema>;
