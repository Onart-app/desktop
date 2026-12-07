import { randomUUID } from 'node:crypto';

import { Command, CommanderError, InvalidArgumentError } from 'commander';

import { ERROR_CODES, EXIT_CODES } from '@onart/contracts';

import { answersOf } from './answers.ts';
import { apiHelpFor } from './api-help.ts';
import { callIdentity } from './call-identity.ts';
import { withHints } from './error-hints.ts';
import { invalidInput } from './failure.ts';
import { helpFor, pathOf, resolveCommand, usageLineOf } from './help-render.ts';
import { rootText, studioState } from './help-root.ts';
import { registerApi } from './register-api.ts';
import { registerApp } from './register-app.ts';
import { registerCloud } from './register-cloud.ts';
import { registerBoard } from './register-board.ts';
import { registerCollections } from './register-collection.ts';
import { registerDisk } from './register-disk.ts';
import { registerFolders } from './register-folders.ts';
import { registerGallery } from './register-gallery.ts';
import { registerHelpers } from './register-helpers.ts';
import { registerInstall } from './register-install.ts';
import { registerManage } from './register-manage.ts';
import { registerPicks } from './register-picks.ts';
import { registerPrompt } from './register-prompt.ts';
import { registerProfile } from './register-profile.ts';
import { registerLoras, registerModels, registerRun, registerSize } from './register-run.ts';
import { registerSettings } from './register-settings.ts';
import { registerStudio } from './register-studio.ts';
import { registerTransfer } from './register-transfer.ts';
import { registerWindow } from './register-window.ts';
import { DEFAULT_TIMEOUT_MS } from './studio-call.ts';

import type { CallIdentity } from './call-identity.ts';
import type { CliEnvironment } from './environment.ts';
import type { CommandHost } from './host.ts';
import type { CliOutcome } from './studio-call.ts';
import type { ExitCode } from '@onart/contracts';

/** What a command that prints text, not JSON, ends with: a help layer, the guide. Exit 0. */
interface PlainText {
  readonly exitCode: typeof EXIT_CODES.ok;
  readonly text: string;
}

/**
 * Runs `onart` with `argv` (without the node and script paths): one JSON object on stdout — the command's result, or
 * `{ "error": { code, message, details?, usage?, next? } }` — except help and the guide, which are plain text on stdout, exit 0.
 * Human lines go to stderr only on a terminal (`io.quiet` off); the exit code is from contracts.
 */
export async function runCli(argv: readonly string[], io: CliEnvironment): Promise<ExitCode> {
  const quiet: CliEnvironment = io.quiet === true ? { ...io, stderr: () => undefined } : io;
  const outcome = await parse(argv, quiet).catch((error: unknown) => internal(error));
  if ('text' in outcome) {
    io.stdout(outcome.text);
  } else if ('error' in outcome) {
    io.stdout(`${JSON.stringify({ error: outcome.error })}\n`);
    quiet.stderr(`onart: ${outcome.error.message}\n`);
  } else {
    io.stdout(`${JSON.stringify(outcome.result)}\n`);
    if (outcome.note !== '') {
      quiet.stderr(`${outcome.note}\n`);
    }
  }
  return outcome.exitCode;
}

/** `onart`, `onart help`, `onart --help`: layer 0. */
const isRootHelp = (argv: readonly string[]): boolean =>
  argv.length === 0 || (argv.length === 1 && ['help', '--help', '-h'].includes(argv[0] ?? ''));

async function parse(argv: readonly string[], io: CliEnvironment): Promise<CliOutcome | PlainText> {
  if (isRootHelp(argv)) {
    return { exitCode: EXIT_CODES.ok, text: rootText(await studioState(io)) };
  }
  const api = apiHelpFor(argv);
  if (api !== undefined) {
    return api;
  }
  let outcome: CliOutcome | PlainText | undefined;
  let printed = '';
  const program = buildProgram(io, {
    done: (result) => {
      outcome = result;
    },
    plain: (text) => {
      outcome = { exitCode: EXIT_CODES.ok, text };
    },
    help: (text) => {
      printed += text;
    },
  });
  const hints = (failure: CliOutcome): CliOutcome => {
    if (!('error' in failure)) {
      return failure;
    }
    const reached = resolveCommand(program, argv);
    return withHints(failure, { argv, path: pathOf(reached), usage: usageLineOf(reached) });
  };
  try {
    await program.parseAsync([...argv], { from: 'user' });
  } catch (error) {
    if (!(error instanceof CommanderError)) {
      throw error;
    }
    if (error.code === 'commander.helpDisplayed' || error.code === 'commander.help') {
      return { exitCode: EXIT_CODES.ok, text: printed };
    }
    return hints(invalidInput(error.message.replace(/^error: /, ''), { argv }));
  }
  if (outcome === undefined) {
    return internal(new Error('The command produced no result'));
  }
  return 'text' in outcome ? outcome : hints(outcome);
}

/** A bug in `onart` itself still ends with one JSON object (code INTERNAL, exit 2). */
function internal(error: unknown): CliOutcome {
  const message = error instanceof Error ? error.message : String(error);
  return {
    exitCode: EXIT_CODES.jobFailed,
    error: { code: ERROR_CODES.INTERNAL, message: `onart failed: ${message}` },
  };
}

/** Where a build of the program sends what its commands produce. */
interface Sinks {
  readonly done: (outcome: CliOutcome) => void;
  readonly plain: (text: string) => void;
  /** What commander prints for `--help` or a group word: the help layers. */
  readonly help: (text: string) => void;
}

/**
 * The whole `onart` command tree for `io`, results going to `sinks`. Exported so a test can walk every registered command (the
 * help budgets, `help-budgets.test.ts`).
 */
export function buildProgram(io: CliEnvironment, sinks: Sinks): Command {
  const program = new Command('onart')
    .description('Onart: local image studio')
    .option(
      '--timeout <ms>',
      'how long a read of the studio may take; a change and the polls of a wait get longer',
      parseTimeout,
      DEFAULT_TIMEOUT_MS,
    )
    .exitOverride()
    .configureHelp({
      formatHelp: (command) => (command.parent === null ? rootText('') : helpFor(command)),
    })
    .configureOutput({
      writeOut: sinks.help,
      writeErr: sinks.help,
      // Errors are printed once, as JSON, by runCli.
      outputError: () => undefined,
    });
  // One identity per run: the command's path (`run`, `project.add`) and its `--author`, sent with every studio request.
  let run: { path: string; author: string | undefined; id: string } | undefined;
  program.hook('preAction', (_root, action) => {
    if (
      io.author !== undefined &&
      action.options.some((option) => option.long === '--author') &&
      action.getOptionValue('author') === undefined
    ) {
      action.setOptionValue('author', io.author);
    }
    run = {
      path: pathOf(action).join('.'),
      // a command with no `--author` is still signed: by the MCP door's author, else the call log names the client `cli`
      author: action.opts<{ author?: string }>().author ?? io.author,
      id: randomUUID(),
    };
  });
  const identity = (action?: string): CallIdentity | undefined =>
    run && callIdentity(io.channel ?? 'cli', action ?? run.path, run.author, run.id);
  const shaped = answersOf(program, io);
  const host: CommandHost = {
    program,
    io,
    done: (outcome) => {
      sinks.done(shaped(outcome));
    },
    plain: sinks.plain,
    identity,
  };
  registerStudio(host);
  registerRun(host);
  registerLoras(host);
  registerHelpers(host);
  registerModels(host);
  registerSize(host);
  registerManage(host);
  registerPicks(host);
  registerProfile(host);
  registerCollections(host);
  registerGallery(host);
  registerInstall(host);
  registerSettings(host);
  registerDisk(host);
  registerCloud(host);
  registerFolders(host);
  registerTransfer(host);
  registerPrompt(host);
  registerBoard(host);
  registerWindow(host);
  registerApi(host);
  registerApp(host);
  return program;
}

function parseTimeout(value: string): number {
  const ms = Number(value);
  if (!Number.isInteger(ms) || ms <= 0) {
    throw new InvalidArgumentError('expected a positive whole number of milliseconds');
  }
  return ms;
}
