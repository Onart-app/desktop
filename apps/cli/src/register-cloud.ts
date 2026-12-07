import { cloudSpendCommand } from './cloud-command.ts';
import { document } from './help-notes.ts';
import { runOnStudio } from './host.ts';

import type { CommandHost } from './host.ts';

/** Registers `cloud spend`: what this month's calls of the cloud models cost, by the studio's own estimate (read only). */
export function registerCloud(host: CommandHost): void {
  const cloud = host.program
    .command('cloud')
    .description('the cloud models: what this month has spent');
  document(
    cloud
      .command('spend')
      .description("this month's paid calls and their sum (read only)")
      .action(async () => {
        await runOnStudio(host, cloudSpendCommand);
      }),
    {
      example: 'onart cloud spend',
      notes: [
        '`entries` lists each paid call with its estimate: `charged` when its frame arrived, `maybe` when it ended any other way after the provider accepted it. The sum is the studio’s estimate, never the provider’s invoice.',
        'A request or a queued frame past the user’s monthly `limit` is refused `spend-limit`; the limit is the user’s to set.',
      ],
    },
  );
}
