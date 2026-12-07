import {
  CLI_ERROR_CODES,
  CollectionIdSchema,
  ERROR_CODES,
  FrameIdSchema,
  LookSchema,
  exitCodeForError,
  ProjectIdSchema,
  UiCommandSchema,
  UiResultSchema,
  WorkspaceIdSchema,
} from '@onart/contracts';

import { boardSectionIdOf } from './board-commands.ts';
import { findCollection } from './collection-commands.ts';
import { CliAbort, invalidInput, isFailure } from './failure.ts';
import { findProject } from './run-command.ts';
import { paramsOfSpecs, parseLoraSpec } from './run-input.ts';
import { askPoll, succeed } from './studio-call.ts';
import { findWorkspace } from './workspace-commands.ts';

import type { CliFailure } from './failure.ts';
import type { CliOutcome, StudioContext } from './studio-call.ts';
import type { ErrorCode, UiCommand, UiFill, UiResult } from '@onart/contracts';

/** The error each reason of a window's answer is reported as. */
const REASON_CODES: Readonly<Record<NonNullable<UiResult['reason']>, ErrorCode>> = {
  'no-window': ERROR_CODES.NOT_FOUND,
  busy: ERROR_CODES.CONFLICT,
  'no-shell': ERROR_CODES.CONFLICT,
  'not-found': ERROR_CODES.NOT_FOUND,
  refused: ERROR_CODES.INVALID_INPUT,
  nothing: ERROR_CODES.NOT_FOUND,
};

/** What an agent is told when no window answered, and the command that brings one. */
const NO_WINDOW = 'No window is open; `onart window open` opens one';

/** A window's refusal as the command's failure: the reason beside its code, and what the window said. */
function refusal(answer: UiResult): CliFailure {
  const reason = answer.reason ?? 'refused';
  const code = REASON_CODES[reason];
  const why = answer.result?.why;
  const message =
    reason === 'no-window'
      ? NO_WINDOW
      : reason === 'busy'
        ? 'The window is busy; try again later'
        : `The window did not do it (${reason})${typeof why === 'string' ? `: ${why}` : ''}`;
  return {
    exitCode: exitCodeForError(code),
    error: {
      code,
      message,
      details: { reason, ...(reason === 'no-window' ? { next: 'onart window open' } : {}) },
    },
  };
}

/**
 * Asks the open window to do `command` (`ui.command`); the window's answer, or the failure it is. It queues nothing, so a studio
 * that is gone reads as unreachable (`onart up` helps), never as an answer that may have been lost; the bound outlasts the 3 s the
 * studio waits for a window.
 */
async function ask(ctx: StudioContext, command: UiCommand): Promise<UiResult> {
  return askPoll(ctx, 'ui.command', UiResultSchema, (client, options) =>
    client.ui.command({ command }, options),
  );
}

/** A window's answer as the command's outcome: `{ done: true, … }` with what the window reported, or its refusal. */
function outcomeOf(answer: UiResult, note: string): CliOutcome {
  return answer.done ? succeed({ done: true, ...answer.result }, note) : refusal(answer);
}

/** Runs `command` in the open window and reports the window's answer. */
export async function windowCommand(
  ctx: StudioContext,
  command: UiCommand,
  note: string,
): Promise<CliOutcome> {
  return outcomeOf(await ask(ctx, command), note);
}

/** `onart window`: what is on screen; with no window, or the studio closed, `{ open: false }` (not an error). */
export async function windowStateCommand(ctx: StudioContext): Promise<CliOutcome> {
  let answer: UiResult;
  try {
    answer = await ask(ctx, { kind: 'state' });
  } catch (error) {
    if (
      error instanceof CliAbort &&
      error.failure.error.code === CLI_ERROR_CODES.STUDIO_UNREACHABLE
    ) {
      return succeed({ open: false }, 'the studio is closed');
    }
    throw error;
  }
  if (answer.reason === 'no-window') {
    return succeed({ open: false }, 'no window is open');
  }
  return outcomeOf(answer, 'window state');
}

/** `onart restart front`: the open window reloads its page and nothing else. */
export function restartFrontCommand(ctx: StudioContext): Promise<CliOutcome> {
  return windowCommand(ctx, { kind: 'reload' }, 'the window reloads');
}

/** What `onart window look` takes: each field is a pick of the device's look. */
export interface LookFlags {
  readonly language?: string | undefined;
  readonly theme?: string | undefined;
}

/** `onart window look`: picks the window's language and theme as if picked in the settings; with no flag it tells the look in force. */
export function windowLookCommand(ctx: StudioContext, flags: LookFlags): Promise<CliOutcome> {
  const given = LookSchema.partial().safeParse({
    ...(flags.language === undefined ? {} : { language: flags.language }),
    ...(flags.theme === undefined ? {} : { theme: flags.theme }),
  });
  return given.success
    ? windowCommand(ctx, { kind: 'look', look: given.data }, 'the window’s look')
    : Promise.resolve(
        invalidInput('--language is system, uk or en; --theme is system, dark or light'),
      );
}

/** What `onart window show` takes. */
export interface ShowFlags {
  readonly workspace?: string | undefined;
  readonly project?: string | undefined;
  readonly collection?: string | undefined;
  /** `--board`: the workspace's board. */
  readonly board?: boolean | undefined;
  /** `--at`: a frame or a section of the board to centre it on. */
  readonly at?: string | undefined;
  readonly frame?: string | undefined;
  readonly select?: string | undefined;
  readonly compare?: string | undefined;
  readonly settings?: string | undefined;
  readonly catalog?: string | undefined;
}

const idList = (value: string | undefined): string[] | undefined =>
  value === undefined
    ? undefined
    : value
        .split(',')
        .map((one) => one.trim())
        .filter(Boolean);

/** The workspace named by id or name. */
async function workspaceIdOf(ctx: StudioContext, ref: string): Promise<string> {
  return WorkspaceIdSchema.safeParse(ref).success ? ref : (await findWorkspace(ctx, ref)).id;
}

/** The project named by id or slug. */
async function projectIdOf(ctx: StudioContext, ref: string): Promise<string> {
  return ProjectIdSchema.safeParse(ref).success ? ref : (await findProject(ctx, ref)).id;
}

/** The collection named by id or name, in the workspace named. */
async function collectionIdOf(
  ctx: StudioContext,
  ref: string,
  workspace: string | undefined,
): Promise<string> {
  return CollectionIdSchema.safeParse(ref).success
    ? ref
    : (await findCollection(ctx, ref, { workspace })).id;
}

/** What `--board --at` names: a frame (`frm_…`) or a section of the workspace's board, by name or id; the window gets an id. */
async function boardAtOf(
  ctx: StudioContext,
  ref: string,
  workspace: string | undefined,
): Promise<string> {
  return FrameIdSchema.safeParse(ref).success ? ref : boardSectionIdOf(ctx, ref, workspace);
}

/** The fields of `window show` that name no workspace, project or board: they go as they are. */
const plainShow = (flags: ShowFlags): Record<string, unknown> => {
  const compare = idList(flags.compare);
  return {
    ...(flags.frame === undefined ? {} : { frame: flags.frame }),
    ...(flags.select === undefined ? {} : { select: idList(flags.select) }),
    ...(compare === undefined ? {} : { compare }),
    ...(flags.settings === undefined ? {} : { settings: flags.settings }),
    ...(flags.catalog === undefined ? {} : { catalog: flags.catalog }),
  };
};

/** The fields of `window show` that name something to look up: the workspace, the project, the collection and the board. */
const namedShow = async (
  ctx: StudioContext,
  flags: ShowFlags,
): Promise<Record<string, unknown>> => ({
  ...(flags.workspace === undefined
    ? {}
    : { workspace: await workspaceIdOf(ctx, flags.workspace) }),
  ...(flags.project === undefined ? {} : { project: await projectIdOf(ctx, flags.project) }),
  ...(flags.collection === undefined
    ? {}
    : { collection: await collectionIdOf(ctx, flags.collection, flags.workspace) }),
  ...(flags.board === true && {
    board: flags.at === undefined ? {} : { at: await boardAtOf(ctx, flags.at, flags.workspace) },
  }),
});

/** `onart window show`: opens what the flags name in the open window, through the page's own doors. */
export async function windowShowCommand(ctx: StudioContext, flags: ShowFlags): Promise<CliOutcome> {
  if (flags.at !== undefined && flags.board !== true) {
    return invalidInput('--at goes with --board');
  }
  const show: Record<string, unknown> = { ...(await namedShow(ctx, flags)), ...plainShow(flags) };
  if (Object.keys(show).length === 0) {
    return invalidInput(
      'Name something to show: --workspace, --project, --collection, --board, --frame, --select, --compare, --settings or --catalog',
    );
  }
  const command = UiCommandSchema.safeParse({ kind: 'show', show });
  if (!command.success) {
    return invalidInput(
      command.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; '),
    );
  }
  return windowCommand(ctx, command.data, 'shown');
}

/** What `onart window fill` takes; the text options are read by the caller. */
export interface FillFlags {
  readonly prompt?: string | undefined;
  readonly negative?: string | undefined;
  readonly model?: string | undefined;
  readonly profile?: string | undefined;
  readonly size?: number | undefined;
  readonly aspect?: string | undefined;
  readonly width?: number | undefined;
  readonly height?: number | undefined;
  readonly count?: number | undefined;
  readonly seed?: string | undefined;
  readonly steps?: number | undefined;
  readonly cfg?: number | undefined;
  readonly sampler?: string | undefined;
  readonly scheduler?: string | undefined;
  readonly param?: readonly string[] | undefined;
  readonly lora?: readonly string[] | undefined;
  readonly ref?: readonly string[] | undefined;
  readonly init?: string | undefined;
  readonly transparent?: boolean | undefined;
  readonly from?: string | undefined;
  readonly refine?: string | undefined;
}

/** The fields `fill` sends as they are. */
const PLAIN = [
  'prompt',
  'negative',
  'model',
  'profile',
  'size',
  'aspect',
  'width',
  'height',
  'count',
  'seed',
  'steps',
  'cfg',
  'sampler',
  'scheduler',
  'init',
  'transparent',
  'from',
  'refine',
] as const;

/** The `fill` of a command line (flags in the contract's words), or the failure a flag is. */
export function fillOf(flags: FillFlags): UiFill | CliFailure {
  try {
    const fill: Record<string, unknown> = {};
    for (const key of PLAIN) {
      if (flags[key] !== undefined) fill[key] = flags[key];
    }
    if (flags.param !== undefined) fill.params = paramsOfSpecs(flags.param);
    if (flags.lora !== undefined) fill.loras = flags.lora.map(parseLoraSpec);
    if (flags.ref !== undefined) fill.refs = [...flags.ref];
    const parsed = UiCommandSchema.safeParse({ kind: 'fill', fill });
    if (!parsed.success) {
      return invalidInput(
        parsed.error.issues
          .map((issue) => `${issue.path.slice(1).join('.')}: ${issue.message}`)
          .join('; '),
      );
    }
    return parsed.data.kind === 'fill' ? parsed.data.fill : invalidInput('not a fill');
  } catch (error) {
    if (error instanceof RangeError) {
      return invalidInput(error.message);
    }
    throw error;
  }
}

/** `onart window fill`: the fields reach the open panel at once, as one act of the action history. */
export async function windowFillCommand(ctx: StudioContext, fill: UiFill): Promise<CliOutcome> {
  if (Object.keys(fill).length === 0) {
    return invalidInput(
      'Nothing to fill: give --prompt, --model, --size, … (onart window fill --help)',
    );
  }
  return windowCommand(ctx, { kind: 'fill', fill }, 'the panel is filled');
}

/** Whether a failure of `window open`'s raise means there is no window to raise: none answered, or the studio is closed. */
export const noWindowFailure = (outcome: CliOutcome): outcome is CliFailure =>
  isFailure(outcome) &&
  (outcome.error.code === CLI_ERROR_CODES.STUDIO_UNREACHABLE ||
    (outcome.error.details as { reason?: unknown } | undefined)?.reason === 'no-window');

/** Asks the open window to take the front (`window open` when one is open). */
export function windowRaiseCommand(ctx: StudioContext): Promise<CliOutcome> {
  return windowCommand(ctx, { kind: 'raise' }, 'the window is in front');
}
