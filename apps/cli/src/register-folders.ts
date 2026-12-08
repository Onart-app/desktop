import { destroys, wordOf } from './confirm.ts';
import { foldersMoveCommand } from './folder-commands.ts';
import { document } from './help-notes.ts';
import { runOnStudio } from './host.ts';
import { commandNamed } from './subcommands.ts';

import type { Command } from 'commander';
import type { FoldersMoveFlags } from './folder-commands.ts';
import type { CommandHost } from './host.ts';

/** Registers `folders move`: the move of the gallery, models or engine folder, as the window's «Теки» asks it. */
export function registerFolders(host: CommandHost): void {
  const folders = commandNamed(
    host.program,
    'folders',
    'move the gallery, models or engine folder',
  );
  document(
    destroys(
      folders
        .command('move')
        .description('move a folder, or only point at a new one')
        .argument('<kind>', 'gallery, models or engine')
        .argument('<folder>', 'the new folder')
        .option('--move', 'copy and check the files, switch live, delete the old copies')
        .option('--use', 'only point at the new folder: the files stay'),
    ).action(async (kind: string, folder: string, flags: FoldersMoveFlags, self: Command) => {
      await runOnStudio(host, (ctx) =>
        foldersMoveCommand(ctx, host.io, { kind, folder }, { ...flags, ...wordOf(self) }),
      );
    }),
    {
      example: 'onart folders move models F:\\Models --move --yes',
      notes: [
        '`--move` holds what uses the folder (a job, a download or an install refuses it: `busy`), copies each file and checks it by sha256, switches the folder live and deletes each old file whose copy matched; a copy that does not match leaves its source. The engine is rebuilt at the new folder, its venv never copied. It answers `moving`; read `onart api folders.status`, stop it before the switch with `onart api folders.cancel`.',
        '`--use` only changes the setting (`paths.<kind>`); which of the two is wanted is the user’s word.',
      ],
    },
  );
}
