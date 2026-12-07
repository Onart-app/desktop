import { DEFAULT_THREAD_SLUG } from '@onart/contracts';
import { InvalidArgumentError } from 'commander';

import { PROVIDER_FLAG_HELP } from './provider-flag.ts';
import { withStudio } from './studio-call.ts';
import { DEFAULT_WAIT_SECONDS } from './wait.ts';

import type { CallIdentity } from './call-identity.ts';
import type { CliEnvironment } from './environment.ts';
import type { CliOutcome, StudioContext } from './studio-call.ts';
import type { StudioTarget } from './studio-target.ts';
import type { Command } from 'commander';

/** What every command registration gets: the root command, the environment and the result sink. */
export interface CommandHost {
  readonly program: Command;
  readonly io: CliEnvironment;
  /** Hands the command's outcome to `runCli`, which prints it. */
  readonly done: (outcome: CliOutcome) => void;
  /** Hands a command's plain text to `runCli`, which prints it as it is (the guide, a help layer): the one exit 0 that is not JSON. */
  readonly plain: (text: string) => void;
  /**
   * The identity of this command run (channel `cli`, the command path, its `--author`), set by `program.ts` before the action
   * runs; every studio request of the run carries it, so the call log counts a polling `--wait` as one call. `action` names the call
   * otherwise than by the command path (`onart api` logs `api.<procedure>`). Unset: none.
   */
  readonly identity?: (action?: string) => CallIdentity | undefined;
}

/** Whether the run in progress carries the user's word (`--yes`), per program: set before each action runs. */
const wordGiven = new WeakMap<Command, boolean>();

/**
 * Adds the global option `--yes`: the user's word for an act with no way back, the one flag of it (`confirm.ts` marks the
 * commands that show it and reads it). Every studio request of the run then carries `CONFIRMED_HEADER` (`runOnStudio`), which the
 * studio asks of an agent before a delete for good, the queue cleared or the gallery moved.
 */
export function yesOption(program: Command): void {
  program.option('--yes', 'the user said yes to an act with no way back');
  program.hook('preAction', (_root, action) => {
    wordGiven.set(program, action.optsWithGlobals<{ yes?: boolean }>().yes === true);
  });
}

/**
 * Runs `command` against the studio (located through `ONART_URL`, `target`, the PID file or the
 * default port) with the root `--timeout`, and reports its outcome. `action` is the call log's name for the run
 * when it is not the command path.
 */
export async function runOnStudio(
  host: CommandHost,
  command: (ctx: StudioContext) => Promise<CliOutcome>,
  target?: StudioTarget,
  action?: string,
): Promise<void> {
  const { timeout } = host.program.opts<{ timeout: number }>();
  const identity = host.identity?.(action);
  host.done(
    await withStudio(host.io, timeout, command, {
      ...(target !== undefined && { target }),
      ...(identity !== undefined && { identity }),
      ...(wordGiven.get(host.program) === true && { confirmed: true }),
    }),
  );
}

/** A commander option parser: a whole number of at least `min`. */
export const wholeNumber =
  (min: number) =>
  (value: string): number => {
    const n = Number(value);
    if (!Number.isInteger(n) || n < min) {
      throw new InvalidArgumentError(`expected a whole number, at least ${String(min)}`);
    }
    return n;
  };

/** A commander option parser: any finite number (the contract checks its range). */
export function finiteNumber(value: string): number {
  const n = Number(value);
  if (value.trim() === '' || !Number.isFinite(n)) {
    throw new InvalidArgumentError('expected a number');
  }
  return n;
}

/** A commander option parser for a repeatable option: collects the values in a list. */
export function collect(value: string, previous: readonly string[] = []): string[] {
  return [...previous, value];
}

/** `--project` and `--thread`; `thread` is how the thread's help reads where the default differs. */
export function projectThreadOptions(
  command: Command,
  thread = `thread (default: ${DEFAULT_THREAD_SLUG})`,
  project = 'project, required (onart project list)',
): Command {
  return command.option('--project <slug>', project).option('--thread <slug>', thread);
}

/**
 * `--<name> <text>` with its `--<name>-file <path>` twin (a file, or `-` for stdin: non-Latin and long text belongs in a file,
 * `text-input.ts` reads either); `noun` names the text in the twin's help.
 */
export function textOptions(command: Command, name: string, inline: string, noun: string): Command {
  return command
    .option(`--${name} <text>`, inline)
    .option(`--${name}-file <path>`, `${noun} from a file, or -`);
}

/** `--author`: `agent:<name>`, or `user` where the command may speak as him. */
export function authorOption(command: Command, who = 'user or agent:<name>'): Command {
  return command.option('--author <author>', `${who} (default agent:cli)`);
}

/** What every waiting command's help says about stopping it: the jobs belong to the studio, not to the process that waits. */
export const WAIT_STOP_NOTE =
  'stopping this process does not stop the jobs, they stay queued: `onart cancel <trn_...>` takes them off';

/** The options of a catalog's page: `--installed`, `--limit` (the studio's page is 20 rows) and `--cursor` (the `next` of the last page). */
export function catalogPageOptions(command: Command): Command {
  return command
    .option('--installed', 'only the ones on this PC')
    .option('--provider <name>', PROVIDER_FLAG_HELP)
    .option('--limit <n>', 'rows per page (default 20)', wholeNumber(1))
    .option('--cursor <n>', 'the `next` of the last page', wholeNumber(0));
}

/** `--wait` (`help` says what it follows) with its `--wait-timeout`; the help adds that killing the wait leaves the jobs queued. */
export function waitOptions(command: Command, help: string): Command {
  return waitTimeoutOption(command.option('--wait', help));
}

/** `--wait-timeout <s>`: how long a following command waits before it exits 3; `seconds` is the default it names. */
export function waitTimeoutOption(command: Command, seconds = DEFAULT_WAIT_SECONDS): Command {
  return command.option(
    '--wait-timeout <s>',
    `give up after N s (exit 3); default ${String(seconds)}`,
    wholeNumber(1),
  );
}
