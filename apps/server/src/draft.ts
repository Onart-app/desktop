import { makeForgetDraft, makeGetDraft, makeSetDraft } from '@onart/core';

import type { DraftDeps, EventBus, ForgetDraft, GetDraft, SetDraft } from '@onart/core';

/** The router's draft use cases: the panel's draft of a workspace, kept in the studio. */
export interface DraftRoutes {
  getDraft: GetDraft;
  setDraft: SetDraft;
}

/**
 * Wires the draft use cases over `studio_meta` (one text per workspace) and the models' manifests, and has a deleted workspace's
 * draft emptied when its `workspace.changed` is heard, so no prompt outlives its workspace. A draft is a row of `studio.db`:
 * it writes no file, so it takes no gallery-move guard and publishes no event.
 */
export const buildDraft = (context: DraftDeps & { bus: EventBus }): DraftRoutes => {
  const forget: ForgetDraft = makeForgetDraft(context);
  context.bus.subscribe((event) => {
    if (event.type === 'workspace.changed') {
      forget(event.data.id);
    }
  });
  return { getDraft: makeGetDraft(context), setDraft: makeSetDraft(context) };
};
