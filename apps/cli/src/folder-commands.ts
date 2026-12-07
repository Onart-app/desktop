import {
  FOLDER_MOVE_KINDS,
  FolderMoveStatusSchema,
  SettingsSetResultSchema,
} from '@onart/contracts';

import { needsYes } from './confirm.ts';
import { invalidInput, isFailure } from './failure.ts';
import { windowsFolder } from './path-input.ts';
import { askChange, succeed } from './studio-call.ts';

import type { YesFlags } from './confirm.ts';
import type { CliEnvironment } from './environment.ts';
import type { CliOutcome, StudioContext } from './studio-call.ts';
import type { FolderMoveKind } from '@onart/contracts';

/** What `onart folders move` takes: the user's answer to the ask «Перенести» or «Використати нову теку». */
export interface FoldersMoveFlags extends YesFlags {
  /** Copy and check the files, switch the folder live and clear the old one. */
  readonly move?: boolean | undefined;
  /** Only point at the new folder: the files stay where they are. */
  readonly use?: boolean | undefined;
}

/** The kind a typed word names, or undefined. */
const kindOf = (typed: string): FolderMoveKind | undefined =>
  FOLDER_MOVE_KINDS.find((kind) => kind === typed);

/**
 * `onart folders move <gallery|models|engine|root> <folder> --move|--use`: the same ask the window makes when a folder changes (`root`,
 * the Onart folder that holds the models and the engines, takes `--move` only). `--move`
 * holds what uses the folder, copies and checks the files (the engine is rebuilt at the folder), switches live and deletes the old
 * copies; it cannot be undone, so it takes the user's `--yes`, and it answers `moving` at once (the studio carries on: read
 * `folders.status`). `--use` is the settings' write (`paths.<kind>`): nothing is copied.
 */
export async function foldersMoveCommand(
  ctx: StudioContext,
  io: CliEnvironment,
  typed: { kind: string; folder: string },
  flags: FoldersMoveFlags,
): Promise<CliOutcome> {
  const kind = kindOf(typed.kind);
  if (kind === undefined) {
    return invalidInput(`"${typed.kind}" is not a folder: use ${FOLDER_MOVE_KINDS.join(', ')}`, {
      kind: typed.kind,
    });
  }
  if ((flags.move === true) === (flags.use === true)) {
    return invalidInput(
      'say what to do with the files: --move copies them to the new folder and deletes the old copies, --use only points at the new folder',
      { kind },
    );
  }
  const to = windowsFolder(io, typed.folder, 'to');
  if (isFailure(to)) {
    return to;
  }
  if (flags.use === true && kind === 'root') {
    return invalidInput(
      'the Onart folder is no setting of its own: --use points at one folder (gallery, models or engine), --move carries the models and the engines to the new folder',
      { kind },
    );
  }
  if (flags.use === true) {
    await askChange(ctx, 'settings.set', SettingsSetResultSchema, (client, options) =>
      client.settings.set({ paths: { [kind]: to } }, options),
    );
    return succeed(
      { kind, use: true },
      `the ${kind} folder is the new one; its files stay where they are`,
    );
  }
  const refusal = needsYes(flags, `Moving the ${kind} folder (the old copies are deleted)`);
  if (refusal !== undefined) {
    return refusal;
  }
  const status = await askChange(ctx, 'folders.move', FolderMoveStatusSchema, (client, options) =>
    client.folders.move({ kind, to }, options),
  );
  return succeed(
    { kind, state: status.state },
    `the ${kind} folder is moving: read \`onart api folders.status\` (or \`gallery.status\`) until it is done`,
  );
}
