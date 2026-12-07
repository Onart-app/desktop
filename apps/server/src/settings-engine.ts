/**
 * The `engine` section of `config.json`: the extra start flags of ComfyUI (`engine.flags`, a list of words: a flag and the values
 * after it) and the first run's switch (`engine.local`, off only). Pure: the settings store (`settings.ts`) calls it under its one write
 * path. A default (an empty list, `local` on) removes its key (and the section with it).
 */
import { AppError, isRecord } from '@onart/contracts';
import { conflictRefusal } from '@onart/core';
import { refuseEngineFlags, usableEngineFlags } from '@onart/infra';

import type { ManageEnvironment } from '@onart/core';
import type { EngineFlagNames } from '@onart/infra';
import type {
  EngineFlagRefusalDetails,
  EngineSettings,
  EngineSettingsPatch,
} from '@onart/contracts';

/** What the engine section reads from a config: its raw `engine` section. */
export interface EngineView {
  engine?: EngineSettingsPatch | undefined;
}

/** What the engine slot knows of its flags: the names its parser lists and the flags it was started with (`null`: it is not running). */
export interface EngineFlagFacts {
  readonly known: () => EngineFlagNames | undefined;
  readonly started: () => readonly string[] | null;
  /** Whether the running engine was started with other memory ceiling flags than a start now passes (absent or not running: no). */
  readonly memoryPending?: () => boolean;
}

/** The stored flag words, in order; none when the section is absent. */
const engineFlagsOf = (view: EngineView): readonly string[] => view.engine?.flags ?? [];

/** The flags an engine start passes: the stored words the engine still takes (`dropped` are left out, each with its values). */
export const engineFlagsToStart = (view: EngineView, known: EngineFlagNames | undefined) =>
  usableEngineFlags(engineFlagsOf(view), known);

/** Whether the first run's switch «Локальна генерація» is on: it is, unless the file says off (`local: false`). */
const localGenerationOn = (view: EngineView): boolean => view.engine?.local !== false;

/**
 * ComfyUI's environment with its install refused `CONFLICT` reason `local-off` while the switch «Локальна генерація» is off, read from the live
 * config at each call: a first engine is downloaded nowhere then. Nothing else is touched: `sync`, `cancel`, `status` and an installed engine
 * stay as they are.
 */
export const gateInstall = (
  manage: ManageEnvironment,
  settings: { config: () => EngineView },
): ManageEnvironment => ({
  ...manage,
  install: () =>
    localGenerationOn(settings.config())
      ? manage.install()
      : Promise.reject(
          conflictRefusal(
            'local-off',
            'local generation is off: turn it on to download the engine',
          ),
        ),
});

/** The `engine` section as a client sees it: the stored words, the ones the installed engine dropped, whether the running engine has other flags, and the local switch. */
export const engineSettingsOf = (view: EngineView, facts: EngineFlagFacts): EngineSettings => {
  const { kept, dropped } = engineFlagsToStart(view, facts.known());
  const started = facts.started();
  return {
    flags: [...engineFlagsOf(view)],
    pending:
      started !== null &&
      (started.join('\0') !== kept.join('\0') || facts.memoryPending?.() === true),
    dropped: [...dropped],
    local: localGenerationOn(view),
  };
};

/**
 * The `engine` section of `config.json` after a change: the patch's list replaces the stored one and an empty list forgets it; `local`
 * is stored only when it is off (on is the default and forgets the key); a section left empty goes. The result is validated by the
 * config's own schema afterwards.
 */
export const engineFile = (
  stored: unknown,
  patch: EngineSettingsPatch,
): Record<string, unknown> | undefined => {
  const was = isRecord(stored) ? stored : {};
  const flags =
    patch.flags === undefined ? was.flags : patch.flags.length === 0 ? undefined : [...patch.flags];
  const local = patch.local === undefined ? was.local : patch.local ? undefined : false;
  const section = {
    ...(flags === undefined ? {} : { flags }),
    ...(local === undefined ? {} : { local }),
  };
  return Object.keys(section).length === 0 ? undefined : section;
};

/**
 * The refusal of the first flag word the studio would not pass: the managed and the studio's own, a word that is no flag, and, when
 * the installed engine's parser is known, what it would stop on (a flag it does not list, two of one group, a wrong value). `undefined` when the patch names no flags or all pass.
 */
export const engineFlagsRefusal = (
  patch: EngineSettingsPatch | undefined,
  known: EngineFlagNames | undefined,
): AppError | undefined => {
  const refused = patch?.flags === undefined ? undefined : refuseEngineFlags(patch.flags, known);
  return refused === undefined ? undefined : flagRefusalError('engine.flags', refused);
};

/** The `INVALID_INPUT` of a refused flag word of `key` (`engine.flags` or `llm.flags`): the English line for logs and agents, the typed `details` the window words. */
export const flagRefusalError = (
  key: EngineFlagRefusalDetails['key'],
  refused: NonNullable<ReturnType<typeof refuseEngineFlags>>,
): AppError =>
  new AppError(
    'INVALID_INPUT',
    `The flag ${refused.flag} of ${key} is refused (${refused.reason}): the studio passes only the flags of the installed engine that it does not manage itself.`,
    {
      details: {
        key,
        reason: refused.reason,
        flag: refused.flag,
        ...(refused.with === undefined ? {} : { with: refused.with }),
      },
    },
  );
