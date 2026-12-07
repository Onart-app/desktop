import {
  AnonymousEndedSchema,
  AnonymousEndInputSchema,
  AnonymousSessionSchema,
  AnonymousStatusSchema,
} from './anonymous.ts';
import { base } from './api-base.ts';

/** The `anonymous` group of the API: the anonymous session, the user's alone. */
export const anonymousProcedures = {
  /**
   * Starts the anonymous session: a workspace of kind `anonymous` holding one project «Сеанс», whose files live
   * under `<data>/anonymous/<workspaceId>/`. A live session is answered as it is. The user's alone: an agent gets `FORBIDDEN`.
   * Emits `workspace.changed` (with the session's `workspaceId`, so only the user's clients get it).
   */
  start: base.output(AnonymousSessionSchema),
  /** Whether a session lives, its workspace and how many of its frames are not kept. The user's alone. */
  status: base.output(AnonymousStatusSchema),
  /**
   * Ends the session and purges it: its jobs cancelled, «Сеанс» removed as `projects.delete` removes a project, its events,
   * its workspace and its folder gone. `CONFLICT` (`details.reason: 'unsaved'`, `unsaved`) while frames remain and `discard`
   * is false. No session: `{ ended: false }`. The user's alone. Emits `workspace.changed`.
   */
  end: base.input(AnonymousEndInputSchema).output(AnonymousEndedSchema),
};
