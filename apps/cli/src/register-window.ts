import { AGENT_INSTANCE_PORTS } from '@onart/contracts';

import { launcherCommand } from './commands.ts';
import { invalidInput, isFailure } from './failure.ts';
import { collect, finiteNumber, runOnStudio, wholeNumber } from './host.ts';
import { runLauncher, runShell } from './launcher-process.ts';
import { succeed, withStudio } from './studio-call.ts';
import { resolveLauncherTarget } from './studio-target.ts';
import { readText } from './text-input.ts';
import {
  fillOf,
  noWindowFailure,
  restartFrontCommand,
  windowCommand,
  windowFillCommand,
  windowLookCommand,
  windowRaiseCommand,
  windowShowCommand,
  windowStateCommand,
} from './window-commands.ts';

import type { CommandHost } from './host.ts';
import type { CliOutcome } from './studio-call.ts';
import type { FillFlags, LookFlags, ShowFlags } from './window-commands.ts';
import type { UiCommand } from '@onart/contracts';
import type { Command } from 'commander';

/** The agent port of the user's own app window: slot 0 of the shell's slots, as the shortcut starts it. */
const USER_WINDOW_PORT = AGENT_INSTANCE_PORTS.from;

/** The text options `window fill` reads from a file as well. */
interface FillOptions extends FillFlags {
  readonly promptFile?: string | undefined;
  readonly negativeFile?: string | undefined;
}

/**
 * The arguments that start the app window as the user's shortcut does, or undefined when the target is not the user's own studio:
 * a studio named by a port, `ONART_URL` or another data folder is a sandbox, and a window of the user's slot must not open on it.
 */
function shellArgs(
  invocation: readonly string[],
  dataDir: string | undefined,
): string[] | undefined {
  const folder = invocation.indexOf('--data-dir');
  const own =
    dataDir !== undefined && invocation[folder + 1] === dataDir && !invocation.includes('--port');
  return own ? ['--data-dir', dataDir, '--agent-port', String(USER_WINDOW_PORT)] : undefined;
}

/**
 * `window open` when no window answers: the app starts as its shortcut starts it (it attaches to the studio, or starts it); for a
 * studio that is not the user's own, or when the app cannot start, the studio is started if it is down and the browser opens on
 * it, as `up --open` does.
 */
async function startWindow(host: CommandHost): Promise<CliOutcome> {
  const invocation = await resolveLauncherTarget(host.io, 'up', { open: true });
  if ('error' in invocation) {
    return invocation;
  }
  const app = host.io.worktree === true ? undefined : shellArgs(invocation.args, host.io.dataDir);
  if (app !== undefined) {
    const started = await launcherCommand(app, host.io.shell ?? runShell);
    if (!isFailure(started)) {
      return succeed({ done: true, opened: 'app', ...started.result }, started.note);
    }
  }
  const launched = await launcherCommand(invocation.args, host.io.launcher ?? runLauncher);
  return isFailure(launched)
    ? launched
    : succeed({ done: true, opened: 'browser', ...launched.result }, launched.note);
}

/** `onart window open`: the open window comes to the front; with none (or a closed studio) the app starts, else the browser opens. */
async function windowOpen(host: CommandHost): Promise<void> {
  const { timeout } = host.program.opts<{ timeout: number }>();
  const identity = host.identity?.();
  const raised = await withStudio(host.io, timeout, windowRaiseCommand, {
    ...(identity === undefined ? {} : { identity }),
  });
  host.done(noWindowFailure(raised) ? await startWindow(host) : raised);
}

/** The text of `--<name>` or `--<name>-file`, for a `fill`. */
function textOf(host: CommandHost, name: string, inline?: string, file?: string) {
  return readText(
    { name, inline, file },
    { cwd: host.io.cwd, distro: host.io.env.WSL_DISTRO_NAME, readStdin: host.io.readStdin },
  );
}

/** `onart window fill`: reads the files, builds the fill, sends it. */
async function windowFill(host: CommandHost, options: FillOptions): Promise<void> {
  try {
    const { promptFile, negativeFile, ...rest } = options;
    const prompt = await textOf(host, 'prompt', options.prompt, promptFile);
    const negative = await textOf(host, 'negative', options.negative, negativeFile);
    const fill = fillOf({
      ...rest,
      ...(prompt === undefined ? {} : { prompt }),
      ...(negative === undefined ? {} : { negative }),
    });
    if ('error' in fill) {
      host.done(fill);
      return;
    }
    await runOnStudio(host, (ctx) => windowFillCommand(ctx, fill));
  } catch (error) {
    if (!(error instanceof RangeError)) {
      throw error;
    }
    host.done(invalidInput(error.message));
  }
}

/** An option of a `window` command: its flags, its one line and, for a number or a list, its parser. */
type OptionRow = readonly [flags: string, help: string, parse?: (value: string) => unknown];

/** The options of `window fill` (each help is one line). */
const FILL_OPTIONS: readonly OptionRow[] = [
  ['--prompt <text>', 'the prompt'],
  ['--prompt-file <path>', 'the prompt from a file or -'],
  ['--negative <text>', 'negative prompt ("" clears)'],
  ['--negative-file <path>', 'negative prompt from a file'],
  ['--model <id>', 'switch to a model (onart models)'],
  ['--profile <name>', 'a profile of that model'],
  ['--size <n>', 'area as an n x n square', wholeNumber(1)],
  ['--aspect <ratio>', 'ratio: 4:5, 16:9'],
  ['--width <px>', 'exact width (with --height)', wholeNumber(1)],
  ['--height <px>', 'exact height (with --width)', wholeNumber(1)],
  ['--count <n>', 'frames per request', wholeNumber(1)],
  ['--seed <n>', 'a fixed seed'],
  ['--steps <n>', 'sampler steps', wholeNumber(1)],
  ['--cfg <n>', 'guidance scale', finiteNumber],
  ['--sampler <name>', 'sampler'],
  ['--scheduler <name>', 'scheduler'],
  ['--param <name=value>', 'a model knob; repeatable', collect],
  ['--lora <name[:strength]>', 'a LoRA; repeatable, replaces', collect],
  ['--ref <frm_…|ast_…>', 'a reference; repeatable, replaces', collect],
  ['--init <frm_…|ast_…>', 'edit base (first reference)'],
  ['--transparent', 'transparent background'],
  ['--from <frm_…>', "start from a frame's request"],
  ['--refine <frm_…>', 'set up a refine of a frame'],
];

/** The options of `window show`. */
const SHOW_OPTIONS: readonly OptionRow[] = [
  ['--workspace <name|id>', 'a workspace'],
  ['--project <slug|id>', 'a project'],
  ['--collection <name|id>', 'a collection'],
  ['--board', 'the workspace’s board'],
  ['--at <frm_…|section>', 'with --board: centre on a frame or a section'],
  ['--frame <frm_…>', 'open the viewer on a frame'],
  ['--select <frm_…,…>', 'select frames in the gallery, scrolled to the first'],
  ['--compare <frm_…,frm_…>', 'compare two frames'],
  ['--settings <section>', 'open a settings section (local-models, cloud, engine, …)'],
  [
    '--catalog <models|loras|llm|upscaler|restorer|cutout|preview-decoder>',
    'open Local models at that type',
  ],
];

/** The options of `window look`. */
const LOOK_OPTIONS: readonly OptionRow[] = [
  ['--language <system|uk|en>', 'the window’s language'],
  ['--theme <system|dark|light>', 'the window’s theme'],
];

/** The commands that only send one `ui.command`. */
const SIMPLE: readonly (readonly [name: string, help: string, command: UiCommand, note: string])[] =
  [
    ['close', "do what the window's ✕ does", { kind: 'close' }, 'the window closes'],
    [
      'history',
      'the action history: rows to undo, redo or walk back to',
      { kind: 'history' },
      'the action history',
    ],
    ['undo', 'roll back the last act', { kind: 'undo' }, 'rolled back'],
    ['redo', 'bring the rolled back act again', { kind: 'redo' }, 'brought back'],
  ];

/** Adds the rows of `rows` to `command` as options. */
function withOptions(command: Command, rows: readonly OptionRow[]): Command {
  for (const [flags, help, parse] of rows) {
    if (parse === undefined) {
      command.option(flags, help);
    } else {
      command.option(flags, help, parse);
    }
  }
  return command;
}

/** Registers `onart window`: what is on screen, and acting in the open window. */
export function registerWindow(host: CommandHost): void {
  const window = host.program
    .command('window')
    .description('the open window: its state, show things, fill the panel')
    .action(async () => {
      await runOnStudio(host, windowStateCommand);
    });
  window
    .command('open')
    .description('raise the window, or open the studio in a browser')
    .action(async () => {
      await windowOpen(host);
    });
  for (const [name, help, command, note] of SIMPLE) {
    window
      .command(name)
      .description(help)
      .action(async () => {
        await runOnStudio(host, (ctx) => windowCommand(ctx, command, note));
      });
  }
  window
    .command('reload')
    .description('reload the page of the window (`restart front`)')
    .action(async () => {
      await runOnStudio(host, restartFrontCommand);
    });
  withOptions(
    window
      .command('show')
      .description('open a workspace, collection, board or frames in the window'),
    SHOW_OPTIONS,
  ).action(async (flags: ShowFlags) => {
    await runOnStudio(host, (ctx) => windowShowCommand(ctx, flags));
  });
  withOptions(
    window.command('fill').description('put a prompt, references and settings into the panel'),
    FILL_OPTIONS,
  ).action(async (options: FillOptions) => {
    await windowFill(host, options);
  });
  withOptions(
    window.command('look').description('set the window’s language and theme, or tell them'),
    LOOK_OPTIONS,
  ).action(async (flags: LookFlags) => {
    await runOnStudio(host, (ctx) => windowLookCommand(ctx, flags));
  });
  window
    .command('back')
    .description('walk the action history to a row (`start`: before all)')
    .argument('<row>', 'a row id from `onart window history`')
    .action(async (row: string) => {
      await runOnStudio(host, (ctx) =>
        windowCommand(ctx, { kind: 'back', row: row === 'start' ? null : row }, 'walked'),
      );
    });
}
