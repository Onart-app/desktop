import { runOnStudio } from './host.ts';
import { settingsCommand, settingsSetCommand } from './settings-commands.ts';

import type { CommandHost } from './host.ts';

/** Registers `settings [key]` and `settings set <key> <value>`: the studio’s settings by dotted keys. */
export function registerSettings(host: CommandHost): void {
  const settings = host.program
    .command('settings')
    .description('settings as dotted keys (llm.baseUrl…)')
    .argument('[key]', 'a key or a section, e.g. llm')
    .action(async (key: string | undefined) => {
      await runOnStudio(host, (ctx) => settingsCommand(ctx, key));
    });
  settings
    .command('set')
    .description('change a setting; it is live at once')
    .argument('<key>', 'a key from `onart settings`')
    .argument('<value>', 'JSON (true, 3, ["a"]) or text')
    .action(async (key: string, value: string) => {
      await runOnStudio(host, (ctx) => settingsSetCommand(ctx, key, value));
    });
}
