import { diskCommand } from './disk-command.ts';
import { document } from './help-notes.ts';
import { runOnStudio } from './host.ts';

import type { CommandHost } from './host.ts';

/** Registers `disk`: what takes the disk, by kind and drive (read only). */
export function registerDisk(host: CommandHost): void {
  document(
    host.program
      .command('disk')
      .description('what takes the disk, by kind and drive (read only)')
      .action(async () => {
        await runOnStudio(host, diskCommand);
      }),
    {
      example: 'onart disk',
      notes: [
        '`kinds` lists models, LoRA, language models, helpers, engines, projects, caches and trashes, each with its places; `drives` the room on each drive and Onart’s bytes on it; `items` the rows of the disk section, each with `free` (how the user deletes it) or `lock` (why it cannot be deleted).',
        'No folder of the PC is named; `--full` adds the places’ paths.',
        'A place counted to its end says `counted`; `counting` holds what was counted so far, never zero. Deleting and emptying the trashes are the user’s.',
      ],
    },
  );
}
