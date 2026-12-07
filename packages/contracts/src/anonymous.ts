import { z } from 'zod';

import { ProjectIdSchema, WorkspaceIdSchema } from './ids.ts';

/**
 * The slug of the anonymous session's one project: one no client can type, since a slug is lowercase letters,
 * digits and hyphens (`SlugSchema`). No command can take or name it, and `anonymous-session` is as free as any other word.
 */
export const ANONYMOUS_PROJECT_SLUG = '~session';

/** The name of the anonymous session's one project, for agents and logs (the SPA words it). */
export const ANONYMOUS_PROJECT_NAME = 'Session';

/** The name of the anonymous session's workspace, for agents and logs (the SPA words it). */
export const ANONYMOUS_WORKSPACE_NAME = 'Anonymous session';

/** What `anonymous.start` answers: the session's workspace and its one project «Сеанс». */
export const AnonymousSessionSchema = z.object({
  workspaceId: WorkspaceIdSchema,
  projectId: ProjectIdSchema,
});
/** The live anonymous session. */
export type AnonymousSession = z.infer<typeof AnonymousSessionSchema>;

/** What `anonymous.status` answers: whether a session lives, its workspace, and how many of its frames are not kept. */
export const AnonymousStatusSchema = z.object({
  active: z.boolean(),
  workspaceId: WorkspaceIdSchema.optional(),
  /** The session's active frames: what an end deletes for good unless they are kept first. */
  unsaved: z.int().nonnegative(),
});
/** What `anonymous.status` answers. */
export type AnonymousStatus = z.infer<typeof AnonymousStatusSchema>;

/** Input of `anonymous.end`: `discard` deletes the frames not kept; without it an end with such frames is refused. */
export const AnonymousEndInputSchema = z.strictObject({ discard: z.boolean() });
/** Input of `anonymous.end`. */
export type AnonymousEndInput = z.infer<typeof AnonymousEndInputSchema>;

/**
 * What `anonymous.end` answers: `ended` is false when no session lived and no folder of one was left (an end is idempotent, and
 * a second one removes a folder the first could not).
 */
export const AnonymousEndedSchema = z.object({ ended: z.boolean() });
/** What `anonymous.end` answers. */
export type AnonymousEnded = z.infer<typeof AnonymousEndedSchema>;

/**
 * The `details` of an `anonymous.end` refused with `CONFLICT`: `unsaved` frames remain and `discard` was false, or the session
 * ended but its `folder` could not be removed (its rows and key are gone; the next end or start tries the folder again).
 */
export const AnonymousRefusalSchema = z.discriminatedUnion('reason', [
  z.object({ reason: z.literal('unsaved'), unsaved: z.int().positive() }),
  z.object({ reason: z.literal('folder') }),
]);
/** The `details` of a refused `anonymous.end`. */
export type AnonymousRefusal = z.infer<typeof AnonymousRefusalSchema>;
