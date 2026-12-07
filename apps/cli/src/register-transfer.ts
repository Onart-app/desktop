import { collect, runOnStudio, wholeNumber } from './host.ts';
import { destroys, wordOf } from './confirm.ts';
import { document } from './help-notes.ts';
import { commandNamed } from './subcommands.ts';
import { transferExportCommand, transferImportCommand } from './transfer-commands.ts';

import type { Command } from 'commander';
import type { CommandHost } from './host.ts';
import type { TransferFlags } from './transfer-commands.ts';

const WAIT_OPTION = ['--wait-timeout <s>', 'give up after s seconds (exit 3)'] as const;
const WORKSPACE_OPTION = ['--workspace <id>', 'only this workspace (ws_…), repeatable'] as const;

/** Registers `onart transfer export | import`: the settings and a gallery as files that move the studio to another PC. */
export function registerTransfer(host: CommandHost): void {
  const transfer = commandNamed(
    host.program,
    'transfer',
    'export and import the settings or a gallery as files',
  );
  document(
    destroys(
      transfer
        .command('export')
        .description('write the settings or a gallery as one zip file')
        .argument('<kind>', 'settings or gallery')
        .option('--folder <dir>', 'where the file goes (default: the PC’s Downloads)')
        .option('--secrets', 'settings: carry the keys too (the user’s word)')
        .option(...WORKSPACE_OPTION, collect)
        .option(...WAIT_OPTION, wholeNumber(1)),
    ).action(async (kind: string, flags: TransferFlags, self: Command) => {
      await runOnStudio(host, (ctx) =>
        transferExportCommand(ctx, host.io, kind, { ...flags, ...wordOf(self) }),
      );
    }),
    {
      example: 'onart transfer export gallery --workspace ws_abc --folder D:\\Move',
      notes: [
        'Settings: every setting and saved library (prompts included), no key unless `--secrets` (the user’s word: `--yes`). Gallery: pictures, records, workspaces, collections, votes, comments; the trash and previews stay out, a frame with a missing file is counted in `skipped`.',
        'The file is `Onart-<kind>-<date>.zip`, never replacing one that is there. A gallery export is a job the command follows to its end; `onart api transfer.cancel` stops it.',
      ],
    },
  );
  document(
    destroys(
      transfer
        .command('import')
        .description('read a settings or gallery file this command wrote')
        .argument('<kind>', 'settings or gallery')
        .argument('<file>', 'the zip file, any path form')
        .option(...WORKSPACE_OPTION, collect)
        .option(...WAIT_OPTION, wholeNumber(1)),
    ).action(async (kind: string, file: string, flags: TransferFlags, self: Command) => {
      await runOnStudio(host, (ctx) =>
        transferImportCommand(ctx, host.io, { kind, file }, { ...flags, ...wordOf(self) }),
      );
    }),
    {
      example: 'onart transfer import gallery D:\\Move\\Onart-gallery-2026-12-07.zip --yes',
      notes: [
        'A gallery import only adds: every workspace is new (a name taken gets a number, «Harbour 2»), every row a new id, and no frame, project, workspace or collection of the studio changes. A failed or stopped one adds nothing.',
        'A settings import replaces the settings with the file’s, so it takes the user’s `--yes`; this PC’s folders, network, door and keys stay, and only the library items the studio lacks are added. `onart api transfer.previewSettings` says what would change first.',
      ],
    },
  );
}
