import { USER_PATH_MAX, hasEntry, withEntryFirst, withoutEntry } from '../domain/path-entry.ts';

import type { RegisteredFolder, UserPath } from './ports.ts';
import type { AgentCommandState } from '@onart/contracts';

/** Where the `onart` command stands: on the user's PATH, could not be put there, or not tried (a test's or agent's studio). */
export type CommandState = AgentCommandState;

/** What {@link makeCommandRegistration} is built from. */
export interface CommandRegistrationDeps {
  readonly path: UserPath;
  /** The folder that holds the launchers: the PATH entry. */
  readonly folder: string;
  /** Where the folder last registered is kept: when it differs from {@link CommandRegistrationDeps.folder} (the install moved), its entry leaves the PATH. */
  readonly registered: RegisteredFolder;
  /** Writes the launchers into {@link CommandRegistrationDeps.folder}, only the ones that differ. */
  readonly writeLaunchers: () => Promise<void>;
  /** Told why a registration failed. */
  readonly onError: (error: unknown) => void;
}

/** The command's registration: its state, and the one act that makes it true. */
export interface CommandRegistration {
  /** `none` until {@link CommandRegistration.register} has ended. */
  state(): CommandState;
  /**
   * Writes the launchers and puts their folder first in the user's PATH unless it already is (a quick read first, so a start that
   * finds everything in place writes nothing; the other copy of Onart on this PC is moved behind it); the entry of the folder registered before, when that was another (the install moved), goes in the same
   * write. Idempotent; never throws: a failure is `failed` and goes to `onError`, and the old folder stays recorded until the PATH is right.
   */
  register(): Promise<CommandState>;
}

/** The PATH text after a registration of `folder`: the entry of the folder registered `before` taken off when that was another, `folder` first. */
const pathAfter = (stored: string, folder: string, before: string | undefined): string => {
  const moved = before !== undefined && !hasEntry(before, folder);
  return withEntryFirst(moved ? withoutEntry(stored, before) : stored, folder);
};

/** The `onart` command's registration: launchers first, then the PATH entry, so the entry never names a folder with no command in it. */
export const makeCommandRegistration = (deps: CommandRegistrationDeps): CommandRegistration => {
  let state: CommandState = 'none';
  return {
    state: () => state,
    register: async () => {
      try {
        await deps.writeLaunchers();
        const stored = await deps.path.read();
        const before = await deps.registered.read();
        const next = pathAfter(stored ?? '', deps.folder, before);
        if (next !== (stored ?? '')) {
          if (next.length > Math.max(USER_PATH_MAX, (stored ?? '').length)) {
            throw new Error(
              `the PATH would reach ${String(next.length)} characters, over ${String(USER_PATH_MAX)}: left as it is`,
            );
          }
          await deps.path.write(next, stored);
        }
        if (before === undefined || !hasEntry(before, deps.folder)) {
          await deps.registered.write(deps.folder);
        }
        state = 'registered';
      } catch (error) {
        state = 'failed';
        deps.onError(error);
      }
      return state;
    },
  };
};
