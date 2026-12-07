import { ERROR_CODES, exitCodeForError } from '@onart/contracts';

import { showsGlobal } from './help-render.ts';

import type { CliFailure } from './failure.ts';
import type { CliOutcome } from './studio-call.ts';
import type { Command } from 'commander';

/** What a command that destroys something takes. */
export interface YesFlags {
  /** `--yes`: the user's word for this act. */
  readonly yes?: boolean | undefined;
}

/**
 * Marks a command as one that deletes for good: its help lists the global `--yes` (`host.ts` registers it once for the whole
 * program; a second `--yes` on a subcommand would never be reached, as the root takes the flag wherever it stands).
 */
export const destroys = (command: Command): Command => showsGlobal(command, '--yes');

/** The user's word for this run (the global `--yes`), as the flags a destroying command reads. */
export const wordOf = (command: Command): YesFlags => ({
  yes: command.optsWithGlobals<{ yes?: boolean }>().yes === true,
});

/**
 * The refusal of a destroying command run without `--yes`, or undefined when it has the word. The studio refuses such a call from
 * an agent as well; this answers before any call, with what to do.
 */
export function needsYes(flags: YesFlags, what: string): CliFailure | undefined {
  return flags.yes === true
    ? undefined
    : {
        exitCode: exitCodeForError(ERROR_CODES.CONFIRM_NEEDED),
        error: {
          code: ERROR_CODES.CONFIRM_NEEDED,
          message: `${what} cannot be undone: ask your user, then run it again with --yes`,
        },
      };
}

/** `run()` when the user said yes, else the refusal that tells the agent to ask: the shape of every command that deletes for good. */
export async function confirmed<T extends object>(
  flags: YesFlags,
  what: string,
  run: () => Promise<CliOutcome<T>>,
): Promise<CliOutcome<T> | CliFailure> {
  return needsYes(flags, what) ?? (await run());
}
