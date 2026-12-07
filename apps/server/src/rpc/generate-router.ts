import { authored, isLead } from '../http/remote-guard.ts';
import { ifNotLoadedOf } from './memory-router.ts';
import { refuseOtherSide } from './queue-router.ts';

import type { AnonymousScope } from '../anonymous-scope.ts';
import type { ApiContract } from '@onart/contracts';
import type { MoreFrames, ResolveFrameSize, SubmitGeneration } from '@onart/core';
import type { implement } from '@orpc/server';

/** The implementer `createRouter` builds the router from. */
type Implementer = ReturnType<typeof implement<ApiContract>>;

/** What the `generate` handlers call. */
export interface GenerateRoutes {
  submitGeneration: SubmitGeneration;
  /** `generate.more`: more frames for a queued request, by the submit's own checks. */
  moreFrames: MoreFrames;
  /** `generate.size`: the size a request would get, by the function a submit calls. */
  frameSize: ResolveFrameSize;
  /** The other side's turn is `NOT_FOUND` for a raise. */
  scope: Pick<AnonymousScope, 'sideOf'>;
}

/**
 * `generate.submit` as the door calls it: the request stamped with its author, and with who the door knows is asking (an agent
 * may not spend whatever author its request claims).
 */
const submitGenerationOf = (
  deps: Pick<GenerateRoutes, 'submitGeneration'>,
  input: Parameters<SubmitGeneration>[0],
  context: unknown,
) =>
  deps.submitGeneration(
    {
      ...authored(input, context),
      ifNotLoaded: input.ifNotLoaded ?? ifNotLoadedOf(context),
    },
    { agent: !isLead(context) },
  );

/** The handlers of the `generate` group: a request, more frames for a queued one, and the size a request would get. */
export const generateRouter = (os: Implementer, deps: GenerateRoutes) => ({
  generate: {
    submit: os.generate.submit.handler(({ input, context }) =>
      submitGenerationOf(deps, input, context),
    ),
    more: os.generate.more.handler(({ input, context }) => {
      refuseOtherSide(deps.scope, context, input.turnId);
      return deps.moreFrames(input, {
        agent: !isLead(context),
        ifNotLoaded: ifNotLoadedOf(context),
      });
    }),
    size: os.generate.size.handler(({ input }) => deps.frameSize(input)),
  },
});
