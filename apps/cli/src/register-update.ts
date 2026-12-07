import { document } from './help-notes.ts';
import { runOnStudio } from './host.ts';
import { updateCommand } from './update-command.ts';

import type { CommandHost } from './host.ts';
import type { UpdateOptions } from './update-command.ts';

/** Registers `update`: the app's version and whether a newer one stands, `--check`, `--apply`, `--cancel`. */
export function registerUpdate(host: CommandHost): void {
  document(
    host.program
      .command('update')
      .description('the app’s version and whether a newer one stands; --apply installs it')
      .option('--check', 'ask the release repository now')
      .option('--apply', 'install the newer version (stops the studio)')
      .option('--cancel', 'end an update that has not stopped the studio yet')
      .action(async (options: UpdateOptions) => {
        await runOnStudio(host, (ctx) => updateCommand(ctx, options));
      }),
    {
      example: 'onart update --check',
      notes: [
        '`--apply` is the user’s act: the studio waits for its work to end, fetches the installer from the release, checks its hash, keeps copies of the database and the config, then the app window closes and the installer runs; the new version starts by itself. Run it only when the user asked.',
        '`act` in the answer says where the update stands: `waiting` (names what it waits for), `downloading`, `verifying`, `copying`, `stopping` (the studio is closing), `failed` (before anything changed: `stage` and `reason`), `updated`.',
      ],
    },
  );
}
