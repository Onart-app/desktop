import { conflictRefusal } from '@onart/core';

import { sideIn } from '../http/remote-guard.ts';

import type { AnonymousScope } from '../anonymous-scope.ts';
import type { LibraryRoutes } from '../library.ts';
import type { ApiContract } from '@onart/contracts';
import type { implement } from '@orpc/server';

/** The implementer `createRouter` builds the router from. */
type Implementer = ReturnType<typeof implement<ApiContract>>;

/** The refusal of a save from the session: what it writes would stay in `studio.db` after it ends. */
const refusedFromSession = (what: string) =>
  conflictRefusal('anonymous', `The anonymous session saves no ${what}`);

/**
 * The handlers of the `profiles` and `presets` groups: each only calls its use
 * case; `createRouter` spreads them into the router. A profile or a saved prompt saved, renamed or changed in place from the
 * anonymous session (the caller's side), or a preset scoped to the session's project, is refused `CONFLICT` (`anonymous`):
 * the library is the normal side's and outlives the session. Reading it stays.
 */
export const libraryRouter = (
  os: Implementer,
  deps: LibraryRoutes,
  scope: Pick<AnonymousScope, 'hidden'>,
) => {
  /** Refuses a write of the session's side. */
  const guard = <T>(context: unknown, what: string, run: () => T): T => {
    if (sideIn(context) === 'session') {
      throw refusedFromSession(what);
    }
    return run();
  };
  return {
    profiles: {
      list: os.profiles.list.handler(({ input }) => deps.listProfiles(input)),
      save: os.profiles.save.handler(({ input, context }) =>
        guard(context, 'profile', () => deps.saveProfile(input)),
      ),
      rename: os.profiles.rename.handler(({ input, context }) =>
        guard(context, 'profile', () => deps.renameProfile(input)),
      ),
      update: os.profiles.update.handler(({ input, context }) =>
        guard(context, 'profile', () => deps.updateProfile(input)),
      ),
      delete: os.profiles.delete.handler(({ input }) => deps.deleteProfile(input)),
    },
    presets: {
      list: os.presets.list.handler(({ input }) => deps.listPresets(input)),
      save: os.presets.save.handler(({ input, context }) =>
        guard(context, 'prompt', () => {
          if (input.projectId !== undefined && scope.hidden(input.projectId)) {
            throw refusedFromSession('prompt');
          }
          return deps.savePreset(input);
        }),
      ),
      rename: os.presets.rename.handler(({ input, context }) =>
        guard(context, 'prompt', () => deps.renamePreset(input)),
      ),
      update: os.presets.update.handler(({ input, context }) =>
        guard(context, 'prompt', () => deps.updatePreset(input)),
      ),
      delete: os.presets.delete.handler(({ input }) => deps.deletePreset(input)),
      reorder: os.presets.reorder.handler(({ input }) => deps.reorderPresets(input)),
      restoreBuiltin: os.presets.restoreBuiltin.handler(() => deps.restoreBuiltin()),
    },
  };
};
