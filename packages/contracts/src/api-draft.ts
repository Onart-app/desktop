import { base } from './api-base.ts';
import { DraftGetInputSchema, DraftPatchSchema, DraftSetInputSchema } from './draft.ts';

/**
 * The `draft` group of the API: the parameters panel as the studio keeps it, one per workspace, so a reload or another device
 * finds the request as it was. The window writes it after a short pause in the changes; last write wins. The anonymous session
 * keeps none.
 */
export const draftProcedures = {
  /**
   * The workspace's draft, or `null` when none was written (or the workspace was deleted since). `NOT_FOUND` for an unknown
   * workspace; `CONFLICT` (`details.reason: 'anonymous'`) for the anonymous session's. Any host.
   */
  get: base.input(DraftGetInputSchema).output(DraftPatchSchema.nullable()),
  /**
   * Puts the given fields into the workspace's draft (each replaces the stored one, the rest stays) and answers the draft as
   * stored: `refs` is cut at the largest `refs.max` any model takes. `NOT_FOUND` for an unknown workspace; `CONFLICT`
   * (`details.reason: 'anonymous'`) for the anonymous session's: nothing of the session outlives it. Any host.
   */
  set: base.input(DraftSetInputSchema).output(DraftPatchSchema),
};
