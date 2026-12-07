import type { Command } from 'commander';

/** The four place flags of an `order` command (exactly one is given); `anchor` words what `--before` and `--after` take. */
export function withPlace(command: Command, anchor: string): Command {
  return command
    .option('--first', 'at the start')
    .option('--last', 'at the end')
    .option('--before <id>', `right before this ${anchor}`)
    .option('--after <id>', `right after this ${anchor}`);
}
