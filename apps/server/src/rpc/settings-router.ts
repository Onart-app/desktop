import { ANONYMOUS_PROMPTS_KEY } from '@onart/contracts';

import { refuseUncheckedConnections, refuseUncheckedServiceKeys } from '../cloud-check.ts';
import { llmAuthorOf, seesNormalOnly } from '../http/remote-guard.ts';
import { promptTextsOf } from '../settings-prompts.ts';

import type { ServiceKeyCheck } from '../cloud-check.ts';
import type { DataFolderCheck } from '../data-folder-check.ts';
import type { SettingsStore } from '../settings.ts';
import type { ApiContract, Opened, Settings } from '@onart/contracts';
import type { FolderFacts } from '@onart/core';
import type { implement } from '@orpc/server';

/** The implementer `createRouter` builds the router from. */
type Implementer = ReturnType<typeof implement<ApiContract>>;

/** What the settings handlers call. */
export interface SettingsRoutes {
  /** The live settings behind `settings.get` / `set` / `testLlm`. */
  settings: SettingsStore;
  /** `settings.folders`: the gallery, models and engine folders at rest. */
  folders: FolderFacts;
  /** Asks a named service about a new key before `settings.set` stores it; absent: a key is stored as typed. */
  serviceKeyCheck?: ServiceKeyCheck | undefined;
  /** `settings.dataFolderCheck`: judges a folder as the app's data folder. */
  dataFolderCheck: DataFolderCheck;
  /** `settings.openFolder`: Explorer on a folder that exists. */
  openSettingsFolder: (path: string) => Promise<Opened>;
}

/**
 * The settings as the caller of `context` may see them, in `settings.get`, `settings.set` and the `settings.changed` event: the
 * anonymous session's profile of the assistant's texts is the user's alone, so an agent gets `prompts` without the session's place in
 * `assign` and without a profile only the session uses; the user's clients get them whole.
 */
export const settingsFor = <T extends Pick<Settings, 'prompts'>>(
  settings: T,
  context: unknown,
): T => {
  const assign = settings.prompts?.assign;
  const own = assign?.[ANONYMOUS_PROMPTS_KEY];
  if (!seesNormalOnly(context) || assign === undefined || own === undefined) {
    return settings;
  }
  const rest = Object.entries(assign).filter(([key]) => key !== ANONYMOUS_PROMPTS_KEY);
  const shared = rest.some(([, id]) => id === own);
  const profiles = Object.entries(settings.prompts?.profiles ?? {}).filter(
    ([id]) => shared || id !== own,
  );
  return {
    ...settings,
    prompts: {
      ...(profiles.length === 0 ? {} : { profiles: Object.fromEntries(profiles) }),
      ...(rest.length === 0 ? {} : { assign: Object.fromEntries(rest) }),
    },
  };
};

/**
 * The handlers of the `settings` group: each only calls the live
 * settings or the data-folder judge; `createRouter` spreads them into the router.
 */
export const settingsRouter = (os: Implementer, deps: SettingsRoutes) => ({
  settings: {
    get: os.settings.get.handler(({ context }) => ({
      ...settingsFor(deps.settings.get(), context),
      pathsInForce: deps.settings.pathsInForce(),
      networkInForce: deps.settings.networkInForce(),
    })),
    folders: os.settings.folders.handler(() => deps.folders.read()),
    prompts: os.settings.prompts.handler(({ input, context }) => {
      const texts = promptTextsOf(deps.settings.config(), input);
      // the anonymous session is no one an agent knows
      return seesNormalOnly(context)
        ? { ...texts, usedBy: texts.usedBy.filter((key) => key !== ANONYMOUS_PROMPTS_KEY) }
        : texts;
    }),
    set: os.settings.set.handler(async ({ input, context }) => {
      // a connection is asked of its service before the change takes its place in the settings' queue: nothing is stored after a refusal
      await refuseUncheckedConnections(input.cloud, () => deps.settings.config());
      await refuseUncheckedServiceKeys(input.cloud, deps.serviceKeyCheck);
      return settingsFor(await deps.settings.set(input, llmAuthorOf(context)), context);
    }),
    testLlm: os.settings.testLlm.handler(({ signal }) => deps.settings.testLlm(signal)),
    openFolder: os.settings.openFolder.handler(({ input }) => deps.openSettingsFolder(input.path)),
    dataFolderCheck: os.settings.dataFolderCheck.handler(({ input, context }) =>
      deps.dataFolderCheck(input, !seesNormalOnly(context)),
    ),
  },
});
