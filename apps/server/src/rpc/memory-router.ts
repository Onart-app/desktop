import { SHELL_CLIENT_NAME, SPA_CLIENT_NAME } from '@onart/contracts';

import { actorOf, callerIn, isLead, seesNormalOnly, sideIn } from '../http/remote-guard.ts';
import { actResultFor, refusalFor, withheldOf } from '../side-view.ts';

import type { AnonymousScope } from '../anonymous-scope.ts';
import type { MemoryRoutes, MemoryStatusQuery } from '../memory-side.ts';
import type { ApiContract, MemoryActResult, MemoryStatusInput, ModelId } from '@onart/contracts';
import type { implement } from '@orpc/server';

/** The implementer `createRouter` builds the router from. */
type Implementer = ReturnType<typeof implement<ApiContract>>;

/**
 * Whether a submit that finds its model not in memory waits (`ifNotLoaded` `wait`) or is refused (`refuse`). The default
 * comes from the caller, never from a stored request: the SPA and the shell wait, any other client is refused.
 */
export const ifNotLoadedOf = (context: unknown): 'wait' | 'refuse' =>
  [SPA_CLIENT_NAME, SHELL_CLIENT_NAME].includes(callerIn(context).client ?? '') ? 'wait' : 'refuse';

/** The models `memory.status` is asked about: `peek: 'installed'` is every model `models.list` lists. */
async function queryOf(
  input: MemoryStatusInput,
  listed: () => Promise<readonly { id: ModelId }[]>,
): Promise<MemoryStatusQuery> {
  const peek = input.peek === 'installed' ? (await listed()).map((model) => model.id) : input.peek;
  return { models: input.models, peek };
}

/**
 * The handlers of the `memory` group: each only calls the memory's routes. An agent's status is the
 * {@link AnonymousScope.viewFor} of the reading: the caller's side's memory, the other side's use as `other` and its names withheld.
 */
export const memoryRouter = (
  os: Implementer,
  deps: MemoryRoutes,
  scope: Pick<AnonymousScope, 'viewFor' | 'noteLoad'>,
  listed: () => Promise<readonly { id: ModelId }[]>,
) => {
  const sideOf = (context: unknown) => scope.viewFor(sideIn(context), seesNormalOnly(context));
  /** Runs an act and answers it as the caller's side may read it: what the other side used last is read before the act. */
  const onSide = async (
    context: unknown,
    act: () => Promise<MemoryActResult>,
  ): Promise<MemoryActResult> => {
    const view = sideOf(context);
    // an agent's kind of read: it chooses nothing, so the user's chosen set stays
    const withheld = withheldOf(view, await deps.status({}, false));
    try {
      return actResultFor(view.act(await act()), withheld);
    } catch (error) {
      throw refusalFor(error, withheld);
    }
  };
  return {
    memory: {
      status: os.memory.status.handler(async ({ input, context }) => {
        const status = await deps.status(
          await queryOf(input, listed),
          isLead(context),
          sideIn(context),
        );
        return sideOf(context).memory(status);
      }),
      load: os.memory.load.handler(({ input, context }) =>
        onSide(context, async () => {
          const result = await deps.load(input, actorOf(context));
          // a load from the session names its model to nobody else from here on
          for (const key of result.started) {
            scope.noteLoad(key, sideIn(context));
          }
          return result;
        }),
      ),
      unload: os.memory.unload.handler(({ input, context }) =>
        onSide(context, () => deps.unload(input, actorOf(context))),
      ),
      cancel: os.memory.cancel.handler(({ input }) => deps.cancel(input.key)),
    },
  };
};
