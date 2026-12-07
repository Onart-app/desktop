import { setTimeout as sleep } from 'node:timers/promises';

import {
  CLI_ERROR_CODES,
  ERROR_CODES,
  EXIT_CODES,
  exitCodeForError,
  TransferGalleryExportInputSchema,
  TransferGalleryImportInputSchema,
  TransferSettingsImportedSchema,
  TransferStatusSchema,
  TransferWrittenSchema,
} from '@onart/contracts';

import { needsYes } from './confirm.ts';
import { invalidInput, isFailure, parseInput } from './failure.ts';
import { windowsFolder } from './path-input.ts';
import { askChange, askPoll, succeed } from './studio-call.ts';
import { waitSettings } from './wait.ts';

import type { YesFlags } from './confirm.ts';
import type { CliEnvironment } from './environment.ts';
import type { CliFailure } from './failure.ts';
import type { CliOutcome, StudioContext } from './studio-call.ts';
import type { TransferCause, TransferStatus } from '@onart/contracts';

/** What `onart export` and `onart import` take. */
export interface TransferFlags extends YesFlags {
  /** `export`: the folder the file is written to (the PC's Downloads when absent). */
  readonly folder?: string | undefined;
  /** `export settings`: the file carries the keys. */
  readonly secrets?: boolean | undefined;
  /** `export gallery`, `import gallery`: only these workspaces (ids). */
  readonly workspace?: readonly string[] | undefined;
  /** How long to wait for the gallery's file, in seconds. */
  readonly waitTimeout?: number | undefined;
}

/** What a transfer is of: the settings file or a gallery file. */
const KINDS = ['settings', 'gallery'] as const;
type Kind = (typeof KINDS)[number];

const kindOf = (typed: string): Kind | undefined => KINDS.find((kind) => kind === typed);

/** The refusal of a kind that is neither of the two. */
const unknownKind = (typed: string): CliFailure =>
  invalidInput(`"${typed}" is not a kind: use ${KINDS.join(' or ')}`, { kind: typed });

/** The error code a failed export or import is reported under, by the studio's cause. */
const CAUSE_CODES: Readonly<Record<TransferCause, (typeof ERROR_CODES)[keyof typeof ERROR_CODES]>> =
  {
    cancelled: ERROR_CODES.CANCELLED,
    room: ERROR_CODES.CONFLICT,
    format: ERROR_CODES.INVALID_INPUT,
    copy: ERROR_CODES.INTERNAL,
  };

/** The failure of an export or import that ended `failed`. */
function failedOutcome(status: Extract<TransferStatus, { state: 'failed' }>): CliFailure {
  const code = CAUSE_CODES[status.cause];
  return {
    exitCode: exitCodeForError(code),
    error: { code, message: status.reason, details: { act: status.act, cause: status.cause } },
  };
}

/**
 * Follows a gallery's export or import until it ends (`transfer.status` every poll gap), up to `--wait-timeout` seconds; a limit
 * reached leaves the job running and says how to read or stop it.
 */
async function followUntilEnded(
  ctx: StudioContext,
  io: CliEnvironment,
  started: TransferStatus,
  waitTimeout: number | undefined,
): Promise<TransferStatus | CliFailure> {
  const settings = waitSettings(waitTimeout, io);
  const deadline = Date.now() + settings.timeoutMs;
  let status = started;
  while (status.state === 'running') {
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      return {
        exitCode: EXIT_CODES.waitTimedOut,
        error: {
          code: CLI_ERROR_CODES.WAIT_TIMED_OUT,
          message: `Gave up waiting after ${String(Math.round(settings.timeoutMs / 1000))} s; the ${status.act} keeps running (onart api transfer.status; stop it with onart api transfer.cancel)`,
          details: { act: status.act, bytes: status.bytes, bytesDone: status.bytesDone },
        },
      };
    }
    await sleep(
      Math.min(settings.pollMs, remaining),
      undefined,
      ctx.signal && { signal: ctx.signal },
    );
    status = await askPoll(ctx, 'transfer.status', TransferStatusSchema, (client, options) =>
      client.transfer.status(undefined, options),
    );
  }
  return status;
}

/** The workspaces the user named (ids), or undefined for all. */
const workspacesOf = (flags: TransferFlags): { workspaces?: string[] } =>
  flags.workspace === undefined || flags.workspace.length === 0
    ? {}
    : { workspaces: [...flags.workspace] };

/** The outcome of a gallery act that ran to its end. */
function endedOutcome(status: TransferStatus): CliOutcome {
  if (status.state === 'failed') {
    return failedOutcome(status);
  }
  if (status.state !== 'done') {
    return invalidInput('the studio reports no export or import', {});
  }
  return succeed(
    {
      act: status.act,
      file: status.file.win,
      bytes: status.bytes,
      frames: status.frames,
      workspaces: status.workspaces,
      ...(status.skipped > 0 && { skipped: status.skipped }),
    },
    status.act === 'export'
      ? `exported ${String(status.frames)} frames to ${status.file.win}`
      : `added ${String(status.frames)} frames in ${String(status.workspaces)} workspaces`,
  );
}

/**
 * `onart transfer export <settings|gallery>`: writes the file that moves the studio to another PC. The settings file carries every setting and
 * every saved library (prompts included) and no key, unless `--secrets` (the user's word: `--yes`); the gallery file carries the pictures,
 * workspaces, collections, votes and comments of the named workspaces (all by default), the trash and the previews left out. The file
 * is `Onart-settings-<date>.zip` or `Onart-gallery-<date>.zip` in `--folder` (the PC's Downloads by default); an existing file is never replaced.
 */
export async function transferExportCommand(
  ctx: StudioContext,
  io: CliEnvironment,
  typed: string,
  flags: TransferFlags,
): Promise<CliOutcome> {
  const kind = kindOf(typed);
  if (kind === undefined) {
    return unknownKind(typed);
  }
  let folder: { folder?: string } = {};
  if (flags.folder !== undefined) {
    const to = windowsFolder(io, flags.folder, 'folder');
    if (isFailure(to)) {
      return to;
    }
    folder = { folder: to };
  }
  if (kind === 'settings') {
    const secrets = flags.secrets === true;
    const refusal = secrets
      ? needsYes(flags, 'Writing the keys into a file that can travel')
      : undefined;
    if (refusal !== undefined) {
      return refusal;
    }
    const written = await askChange(
      ctx,
      'transfer.exportSettings',
      TransferWrittenSchema,
      (client, options) => client.transfer.exportSettings({ secrets, ...folder }, options),
    );
    return succeed(
      { file: written.file.win, bytes: written.bytes, secrets },
      `settings written to ${written.file.win}`,
    );
  }
  const input = parseInput(
    TransferGalleryExportInputSchema,
    { ...workspacesOf(flags), ...folder },
    'workspace',
  );
  if (isFailure(input)) {
    return input;
  }
  const started = await askChange(
    ctx,
    'transfer.exportGallery',
    TransferStatusSchema,
    (client, options) => client.transfer.exportGallery(input, options),
  );
  const ended = await followUntilEnded(ctx, io, started, flags.waitTimeout);
  return isFailure(ended) ? ended : endedOutcome(ended);
}

/**
 * `onart transfer import <settings|gallery> <file>`: reads a file `onart transfer export` wrote. A gallery import only adds (every workspace new, a name
 * taken gets a number, every row a new id) and never changes a frame of the studio. A settings import replaces the settings with the
 * file's, keeping this PC's folders, network, door and keys, and adds the library items the studio lacks; it replaces, so it takes the
 * user's `--yes`. `onart api transfer.previewSettings` (or `previewGallery`) says what a file would do.
 */
export async function transferImportCommand(
  ctx: StudioContext,
  io: CliEnvironment,
  typed: { kind: string; file: string },
  flags: TransferFlags,
): Promise<CliOutcome> {
  const kind = kindOf(typed.kind);
  if (kind === undefined) {
    return unknownKind(typed.kind);
  }
  const file = windowsFolder(io, typed.file, 'file');
  if (isFailure(file)) {
    return file;
  }
  if (kind === 'settings') {
    const refusal = needsYes(flags, 'Replacing the settings with a file’s');
    if (refusal !== undefined) {
      return refusal;
    }
    const done = await askChange(
      ctx,
      'transfer.importSettings',
      TransferSettingsImportedSchema,
      (client, options) => client.transfer.importSettings({ file }, options),
    );
    return succeed(done, `settings imported: ${String(done.changes.length)} sections replaced`);
  }
  const input = parseInput(
    TransferGalleryImportInputSchema,
    { file, ...workspacesOf(flags) },
    'workspace',
  );
  if (isFailure(input)) {
    return input;
  }
  const started = await askChange(
    ctx,
    'transfer.importGallery',
    TransferStatusSchema,
    (client, options) => client.transfer.importGallery(input, options),
  );
  const ended = await followUntilEnded(ctx, io, started, flags.waitTimeout);
  return isFailure(ended) ? ended : endedOutcome(ended);
}
